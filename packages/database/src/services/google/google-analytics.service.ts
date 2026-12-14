// The organization's read-only Google Analytics 4 connection (Owned Media, 2026-12-14).
//
// ORGANIZATION-OWNED, ADMINISTRATOR-DRIVEN. One credential per organization, connected by a person who
// holds `integrations:update` (Owner/Admin), from inside their signed session. Reading needs
// `integrations:view`. The organization, the person and the session always come from the principal the web
// tier resolved from the session cookie -- never from the request.
//
// THE GRANT IS analytics.readonly AND NOTHING ELSE. The consent asks for that one scope, offline, with PKCE
// and without accumulating earlier grants. A token reporting anything else is refused whole and nothing is
// stored. It is not revoked either: the OAuth client is shared with Google Workspace, and a Google revoke
// would end the person's Workspace grant. For the same reason disconnecting deletes Loop's copy and never
// calls Google's revoke endpoint.
//
// READS ARE LIVE AND READ-ONLY. Properties come from the Admin API, every page, restricted to the ONE
// configured account; a property outside it can never be reported on. The report is sessions, users and page
// views for complete days ending yesterday in the property's own time zone. Nothing Google returns is
// stored except connection health (last attempt/success/failure class). A metric Google did not report is
// NULL, never 0.
//
// Google, the sealer, authorization, the clock and randomness are injected; the web tier wires the real ones
// (apps/web/src/google-analytics/google-analytics-runtime.ts), tests wire doubles.

import { createHash, createHmac, randomBytes } from 'crypto';
import type { PrismaClient } from '@prisma/client';
import type {
  GoogleAnalyticsFailure,
  GoogleAnalyticsProperty,
  GoogleAnalyticsPropertyListResult,
  GoogleAnalyticsSummary,
  GoogleAnalyticsSummaryResult,
  GoogleTokenInfo,
  GoogleTokenResult,
} from '@emgloop/providers';
import {
  GOOGLE_ANALYTICS_CONNECTION,
  GOOGLE_ANALYTICS_SCOPE,
  GOOGLE_ANALYTICS_WINDOWS,
  organizationConnectionState,
  parseGoogleAnalyticsGrantedScope,
  type GoogleAnalyticsOutcome,
  type GoogleAnalyticsWindow,
  type OrganizationConnectionState,
} from '@emgloop/shared';

import { GoogleAnalyticsRepository, type GoogleAnalyticsConnectionFacts } from '../../repositories/google-analytics.repository';
import { OrganizationCredentialUnopenable, type OrganizationCredentialSealer } from '../connections/organization-credential-sealer';

export interface GoogleAnalyticsPrincipal {
  readonly organizationId: string;
  readonly userId: string;
  readonly name?: string | null;
}

export interface GoogleAnalyticsSessionPrincipal extends GoogleAnalyticsPrincipal {
  readonly sessionId: string;
}

export type GoogleAnalyticsAuthority = 'view' | 'update';

/** Google, as this service needs it. The web tier binds the client, the redirect URI and a hardened fetch. */
export interface GoogleAnalyticsPort {
  authorizationUrl(request: { readonly state: string; readonly codeChallenge: string }): string;
  exchangeCode(code: string, codeVerifier: string): Promise<GoogleTokenResult>;
  refresh(refreshToken: string): Promise<GoogleTokenResult>;
  tokenInfo(accessToken: string): Promise<GoogleTokenInfo | null>;
  listProperties(accessToken: string, accountId: string): Promise<GoogleAnalyticsPropertyListResult>;
  runSummary(accessToken: string, property: string, startDate: string, endDate: string): Promise<GoogleAnalyticsSummaryResult>;
}

export interface GoogleAnalyticsServiceDeps {
  /** Null when the deployment is not fully configured, or its callback origin is not trusted: nothing connects. */
  readonly configured: {
    readonly port: GoogleAnalyticsPort;
    readonly sealer: OrganizationCredentialSealer;
    /** Keys the PKCE verifier derivation (HMAC). The GA4 token key; never the Workspace one. */
    readonly pkceKey: Uint8Array;
    readonly clientId: string;
    readonly accountId: string;
  } | null;
  /** `integrations:<action>` for the principal in their organization. */
  readonly authorize: (principal: GoogleAnalyticsPrincipal, action: GoogleAnalyticsAuthority) => Promise<boolean>;
  readonly repository?: GoogleAnalyticsRepository;
  readonly now?: () => Date;
  readonly randomToken?: () => string;
}

export interface GoogleAnalyticsStatus {
  readonly permitted: true;
  readonly configured: boolean;
  readonly canManage: boolean;
  readonly state: OrganizationConnectionState | 'PENDING_FIRST_READ';
  readonly connection: {
    readonly connectedAt: Date | null;
    readonly connectedByUserId: string | null;
    readonly lastAttemptAt: Date | null;
    readonly lastSucceededAt: Date | null;
    readonly lastFailureClass: string | null;
    readonly scopes: readonly string[];
    /** The account the credential was granted for differs from this deployment's configured account. */
    readonly accountMismatch: boolean;
  } | null;
}

export type GoogleAnalyticsReadFailure =
  | 'NOT_PERMITTED'
  | 'NOT_CONFIGURED'
  | 'NOT_CONNECTED'
  | 'CREDENTIAL_UNOPENABLE'
  | 'REFRESH_REFUSED'
  | 'SCOPE_MISSING'
  | 'PROPERTY_NOT_IN_ACCOUNT'
  | GoogleAnalyticsFailure;

export type GoogleAnalyticsPropertiesResult =
  | { readonly ok: true; readonly properties: readonly GoogleAnalyticsProperty[]; readonly truncated: boolean; readonly outsideAccount: number; readonly accountId: string }
  | { readonly ok: false; readonly failure: GoogleAnalyticsReadFailure };

export interface GoogleAnalyticsReport {
  readonly property: GoogleAnalyticsProperty;
  readonly window: GoogleAnalyticsWindow;
  readonly startDate: string;
  readonly endDate: string;
  readonly timeZone: string;
  readonly summary: GoogleAnalyticsSummary;
  readonly readAt: Date;
}

export type GoogleAnalyticsReportResult = { readonly ok: true; readonly report: GoogleAnalyticsReport } | { readonly ok: false; readonly failure: GoogleAnalyticsReadFailure };

const TOKEN_TEXT = /^[A-Za-z0-9_-]{16,512}$/;
const CODE_TEXT = /^[A-Za-z0-9._\/~+-]{8,2048}$/;

const sha256Hex = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const base64url = (bytes: Buffer) => bytes.toString('base64url');

/** RFC 7636 verifier for a state: HMAC(key, state), 43 base64url chars. Never stored; re-derived at callback. */
export function googleAnalyticsPkceVerifier(key: Uint8Array, state: string): string {
  return base64url(createHmac('sha256', Buffer.from(key)).update('loop-ga4-pkce-verifier:').update(state, 'utf8').digest());
}

/** RFC 7636 S256 challenge. */
export function googleAnalyticsPkceChallenge(verifier: string): string {
  return base64url(createHash('sha256').update(verifier, 'ascii').digest());
}

/** The calendar date `days` before `now`'s date in `timeZone`, YYYY-MM-DD. */
export function googleAnalyticsDateInZone(now: Date, timeZone: string, daysBefore: number): string {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  }
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const utc = new Date(Date.UTC(get('year'), get('month') - 1, get('day')));
  utc.setUTCDate(utc.getUTCDate() - daysBefore);
  return utc.toISOString().slice(0, 10);
}

export class GoogleAnalyticsService {
  private readonly repository: GoogleAnalyticsRepository;
  private readonly now: () => Date;
  private readonly randomToken: () => string;

  constructor(prisma: PrismaClient, private readonly deps: GoogleAnalyticsServiceDeps) {
    this.repository = deps.repository ?? new GoogleAnalyticsRepository(prisma);
    this.now = deps.now ?? (() => new Date());
    this.randomToken = deps.randomToken ?? (() => randomBytes(32).toString('base64url'));
  }

  async status(principal: GoogleAnalyticsPrincipal): Promise<GoogleAnalyticsStatus | { readonly permitted: false }> {
    if (!(await this.deps.authorize(principal, 'view'))) return { permitted: false };
    const [facts, canManage] = await Promise.all([this.repository.facts(principal.organizationId), this.deps.authorize(principal, 'update')]);
    return {
      permitted: true,
      configured: this.deps.configured !== null,
      canManage,
      state: stateOf(facts, this.now()),
      connection: facts && facts.hasCredential
        ? {
            connectedAt: facts.connectedAt,
            connectedByUserId: facts.connectedByUserId,
            lastAttemptAt: facts.lastAttemptAt,
            lastSucceededAt: facts.lastSucceededAt,
            lastFailureClass: facts.lastFailureClass,
            scopes: facts.scopes,
            accountMismatch: !!this.deps.configured && facts.accountId !== null && facts.accountId !== this.deps.configured.accountId,
          }
        : null,
    };
  }

  /** Start a connect: a single-use, session-bound state, and Google's consent URL with a PKCE challenge. */
  async beginConnect(principal: GoogleAnalyticsSessionPrincipal): Promise<{ readonly kind: 'redirect'; readonly url: string } | { readonly kind: 'return'; readonly outcome: GoogleAnalyticsOutcome }> {
    if (!(await this.deps.authorize(principal, 'update'))) return { kind: 'return', outcome: 'NOT_PERMITTED' };
    const configured = this.deps.configured;
    if (!configured) return { kind: 'return', outcome: 'NOT_CONFIGURED' };
    const state = this.randomToken();
    const verifier = googleAnalyticsPkceVerifier(configured.pkceKey, state);
    const opened = await this.repository.openState(principal.organizationId, principal.userId, {
      sessionId: principal.sessionId,
      stateHash: sha256Hex(state),
      verifierHash: sha256Hex(verifier),
      now: this.now(),
    });
    if (opened === 'TOO_MANY_ATTEMPTS') return { kind: 'return', outcome: 'TOO_MANY_ATTEMPTS' };
    return { kind: 'redirect', url: configured.port.authorizationUrl({ state, codeChallenge: googleAnalyticsPkceChallenge(verifier) }) };
  }

  /** Finish a connect from Google's redirect. The state is consumed first, in this session only. */
  async completeConnect(principal: GoogleAnalyticsSessionPrincipal | null, query: { readonly state?: string | null; readonly code?: string | null; readonly error?: string | null }): Promise<GoogleAnalyticsOutcome> {
    const state = typeof query.state === 'string' && TOKEN_TEXT.test(query.state) ? query.state : null;
    if (!principal || !state) return 'STATE_INVALID';
    const { organizationId, userId } = principal;
    const now = this.now();
    const attempt = await this.repository.consumeState(organizationId, userId, principal.sessionId, sha256Hex(state), now);
    if (!attempt) return 'STATE_INVALID';
    if (!(await this.deps.authorize(principal, 'update'))) return 'NOT_PERMITTED';
    const configured = this.deps.configured;
    if (!configured) return 'NOT_CONFIGURED';
    if (typeof query.error === 'string' && query.error !== '') return query.error === 'access_denied' ? 'DECLINED' : 'FAILED';
    const code = typeof query.code === 'string' && CODE_TEXT.test(query.code) ? query.code : null;
    if (!code) return 'INVALID_REQUEST';

    const verifier = googleAnalyticsPkceVerifier(configured.pkceKey, state);
    // A key rotated between start and callback: the verifier no longer matches what was recorded.
    if (sha256Hex(verifier) !== attempt.verifierHash) return 'STATE_INVALID';

    const exchanged = await configured.port.exchangeCode(code, verifier);
    if (!exchanged.ok) return 'FAILED';
    const grant = exchanged.grant;
    // Exactly analytics.readonly. An accumulated (Workspace) grant is refused whole and NOT revoked.
    const scope = parseGoogleAnalyticsGrantedScope(grant.scope);
    if (!scope.ok) return scope.reason === 'EXTRA_SCOPES' ? 'EXTRA_SCOPES' : 'GA_SCOPE_NOT_GRANTED';
    if (!grant.refreshToken) return 'NO_OFFLINE_ACCESS';

    // Google's own account of the token: issued to this client, and (again) no wider than analytics.readonly.
    const info = await configured.port.tokenInfo(grant.accessToken);
    if (info?.audience && info.audience !== configured.clientId) return 'WRONG_CLIENT';
    if (info?.scope) {
      const confirmed = parseGoogleAnalyticsGrantedScope(info.scope);
      if (!confirmed.ok) return confirmed.reason === 'EXTRA_SCOPES' ? 'EXTRA_SCOPES' : 'GA_SCOPE_NOT_GRANTED';
    }

    const sealed = configured.sealer.seal(
      { organizationId, provider: GOOGLE_ANALYTICS_CONNECTION.provider, credentialKind: GOOGLE_ANALYTICS_CONNECTION.credentialKind },
      grant.refreshToken,
    );
    await this.repository.storeGrant(
      organizationId,
      { sealed, scopes: [GOOGLE_ANALYTICS_SCOPE], accountId: configured.accountId, googleSubjectHash: info?.subject ? sha256Hex(info.subject) : null, now },
      { userId, name: principal.name ?? null },
    );
    // A first read, with the access token already in hand, so the connection's health is real at once.
    const listed = await configured.port.listProperties(grant.accessToken, configured.accountId);
    await this.repository.recordAttempt(organizationId, listed.ok ? { succeeded: true, at: now } : { succeeded: false, at: now, failureClass: listed.failure });
    return 'CONNECTED';
  }

  /** Delete Loop's copy of the credential. Google's grant is deliberately NOT revoked (shared client). */
  async disconnect(principal: GoogleAnalyticsPrincipal): Promise<GoogleAnalyticsOutcome> {
    if (!(await this.deps.authorize(principal, 'update'))) return 'NOT_PERMITTED';
    const removed = await this.repository.removeCredential(principal.organizationId, { userId: principal.userId, name: principal.name ?? null }, this.now());
    return removed ? 'DISCONNECTED' : 'NOT_CONNECTED';
  }

  /** Every property of the configured account. */
  async properties(principal: GoogleAnalyticsPrincipal): Promise<GoogleAnalyticsPropertiesResult> {
    const token = await this.accessToken(principal);
    if (!token.ok) return token;
    const configured = this.deps.configured!;
    const listed = await configured.port.listProperties(token.accessToken, configured.accountId);
    await this.record(principal.organizationId, listed.ok ? null : listed.failure);
    if (!listed.ok) return { ok: false, failure: listed.failure };
    return { ok: true, properties: listed.properties, truncated: listed.truncated, outsideAccount: listed.outsideAccount, accountId: configured.accountId };
  }

  /**
   * Sessions, users and page views for one property of the configured account. The property must be in the
   * account's live listing -- a name from the request alone is never enough.
   */
  async report(principal: GoogleAnalyticsPrincipal, propertyName: string, window: GoogleAnalyticsWindow): Promise<GoogleAnalyticsReportResult> {
    const token = await this.accessToken(principal);
    if (!token.ok) return token;
    const configured = this.deps.configured!;
    const listed = await configured.port.listProperties(token.accessToken, configured.accountId);
    if (!listed.ok) {
      await this.record(principal.organizationId, listed.failure);
      return { ok: false, failure: listed.failure };
    }
    const property = listed.properties.find((p) => p.name === propertyName);
    if (!property) return { ok: false, failure: 'PROPERTY_NOT_IN_ACCOUNT' };
    const now = this.now();
    const timeZone = property.timeZone ?? 'UTC';
    const days = GOOGLE_ANALYTICS_WINDOWS[window];
    const startDate = googleAnalyticsDateInZone(now, timeZone, days);
    const endDate = googleAnalyticsDateInZone(now, timeZone, 1);
    const result = await configured.port.runSummary(token.accessToken, property.name, startDate, endDate);
    await this.record(principal.organizationId, result.ok ? null : result.failure);
    if (!result.ok) return { ok: false, failure: result.failure };
    return { ok: true, report: { property, window, startDate, endDate, timeZone: result.summary.quality.timeZone ?? timeZone, summary: result.summary, readAt: now } };
  }

  /** An access token for one read, in memory only. */
  private async accessToken(principal: GoogleAnalyticsPrincipal): Promise<{ readonly ok: true; readonly accessToken: string } | { readonly ok: false; readonly failure: GoogleAnalyticsReadFailure }> {
    if (!(await this.deps.authorize(principal, 'view'))) return { ok: false, failure: 'NOT_PERMITTED' };
    const configured = this.deps.configured;
    if (!configured) return { ok: false, failure: 'NOT_CONFIGURED' };
    const { organizationId } = principal;
    const sealed = await this.repository.sealedCredential(organizationId);
    if (!sealed) return { ok: false, failure: 'NOT_CONNECTED' };
    let refreshToken: string;
    try {
      refreshToken = configured.sealer.open({ organizationId, provider: GOOGLE_ANALYTICS_CONNECTION.provider, credentialKind: GOOGLE_ANALYTICS_CONNECTION.credentialKind }, sealed);
    } catch (err) {
      if (!(err instanceof OrganizationCredentialUnopenable)) throw err;
      await this.record(organizationId, 'CREDENTIAL_UNOPENABLE');
      return { ok: false, failure: 'CREDENTIAL_UNOPENABLE' };
    }
    const refreshed = await configured.port.refresh(refreshToken);
    if (!refreshed.ok) {
      const failure = refreshed.failure === 'INVALID_GRANT' ? 'REFRESH_REFUSED' : refreshed.failure === 'TIMEOUT' || refreshed.failure === 'NETWORK' ? refreshed.failure : 'REJECTED';
      await this.record(organizationId, failure);
      return { ok: false, failure };
    }
    // The refreshed token must still carry analytics.readonly. Anything else it may report is not stored here
    // (nothing is) and not used: this token only ever calls the Analytics Admin and Data APIs.
    if (refreshed.grant.scope !== null && !refreshed.grant.scope.split(/\s+/).includes(GOOGLE_ANALYTICS_SCOPE)) {
      await this.record(organizationId, 'SCOPE_MISSING');
      return { ok: false, failure: 'SCOPE_MISSING' };
    }
    return { ok: true, accessToken: refreshed.grant.accessToken };
  }

  private async record(organizationId: string, failure: string | null): Promise<void> {
    const at = this.now();
    await this.repository.recordAttempt(organizationId, failure === null ? { succeeded: true, at } : { succeeded: false, at, failureClass: failure });
  }
}

function stateOf(facts: GoogleAnalyticsConnectionFacts | null, now: Date): GoogleAnalyticsStatus['state'] {
  if (facts && facts.hasCredential && facts.status === 'PENDING' && !facts.lastAttemptAt) return 'PENDING_FIRST_READ';
  // recordAttempt clears the failure class on every success, so a present one means the LATEST read failed.
  if (facts && facts.hasCredential && facts.lastFailureClass) return 'FAILING';
  return organizationConnectionState(facts, now);
}
