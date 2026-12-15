// The organization's read-only Google Search Console connection (Owned Media, 2026-12-15).
//
// ORGANIZATION-OWNED, ADMINISTRATOR-DRIVEN, SEPARATE FROM GA4. One credential per organization in its own
// provider_connections row, connected by a person holding `integrations:update` (Owner/Admin) from inside their
// signed session; reading needs `integrations:view`. The organization, person and session always come from the
// principal the web tier resolved from the session cookie -- never from the request.
//
// THE GRANT IS webmasters.readonly AND NOTHING ELSE: one scope, offline, PKCE, no accumulation of earlier grants
// (GA4's or Workspace's). Anything wider is refused whole and NOT revoked, and disconnecting deletes Loop's copy
// without calling Google's revoke endpoint: the "EMG Loop Web" client is shared, and a Google revoke could end
// the Workspace and GA4 grants as well.
//
// KEYS. The refresh token is sealed, and PKCE verifiers derived, under keys DERIVED from the GA4 key material with
// HKDF and Search-Console-only labels. A GA4 ciphertext can never open as a Search Console one or the reverse
// (the sealer also binds the provider), and no new secret has to be provisioned. Rotating the GA4 key material
// makes the stored Search Console credential unopenable too (CREDENTIAL_UNOPENABLE: reconnect).
//
// SITES ARE NEVER GUESSED. A property is read only through the `searchConsoleSiteUrl` recorded on the
// organization's OWN web_properties row (unique across Loop, so one site belongs to one organization), and only
// when the connected account's live Sites list holds that EXACT string with a readable permission. A row Google
// returns for a page outside the site is dropped and counted.
//
// READS ARE LIVE, BOUNDED AND NOT STORED. A review reads at most SEARCH_CONSOLE_LIMITS.maxRequestsPerReview
// Search Analytics requests, one page each of at most `topRows` rows, sequentially, within a wall-clock budget;
// each request has the adapter's own timeout. Nothing Google returns is stored except connection health.
//
// Google, the sealer, authorization, the registry, the clock and randomness are injected; the web tier wires the
// real ones (apps/web/src/google-search-console/google-search-console-runtime.ts), tests wire doubles.

import { createHash, hkdfSync, randomBytes } from 'crypto';
import type { PrismaClient, WebProperty } from '@prisma/client';
import type {
  GoogleSearchConsoleDimension,
  GoogleSearchConsoleFailure,
  GoogleSearchConsoleReportResult,
  GoogleSearchConsoleSitesResult,
  GoogleTokenInfo,
  GoogleTokenResult,
} from '@emgloop/providers';
import {
  GOOGLE_SEARCH_CONSOLE_CONNECTION,
  GOOGLE_SEARCH_CONSOLE_SCOPE,
  SEARCH_CONSOLE_LIMITS,
  minimizeSearchQuery,
  organizationConnectionState,
  parseGoogleSearchConsoleGrantedScope,
  parseSearchConsoleSiteUrl,
  searchConsolePageWithinSite,
  searchConsolePermissionReadable,
  searchConsoleWindowDates,
  type GoogleSearchConsoleOutcome,
  type OrganizationConnectionState,
  type SearchConsoleSite,
} from '@emgloop/shared';

import { GoogleSearchConsoleRepository } from '../../repositories/google-search-console.repository';
import type { OrganizationGoogleGrantFacts } from '../../repositories/organization-google-grant.repository';
import { WebPropertyRepository } from '../../repositories/web-property.repository';
import { OrganizationCredentialUnopenable, type OrganizationCredentialSealer } from '../connections/organization-credential-sealer';
import { googleAnalyticsPkceChallenge, googleAnalyticsPkceVerifier } from './google-analytics.service';

export interface GoogleSearchConsolePrincipal {
  readonly organizationId: string;
  readonly userId: string;
  readonly name?: string | null;
}

export interface GoogleSearchConsoleSessionPrincipal extends GoogleSearchConsolePrincipal {
  readonly sessionId: string;
}

/** Google, as this service needs it. The web tier binds the client, the redirect URI and a hardened fetch. */
export interface GoogleSearchConsolePort {
  authorizationUrl(request: { readonly state: string; readonly codeChallenge: string }): string;
  exchangeCode(code: string, codeVerifier: string): Promise<GoogleTokenResult>;
  refresh(refreshToken: string): Promise<GoogleTokenResult>;
  tokenInfo(accessToken: string): Promise<GoogleTokenInfo | null>;
  listSites(accessToken: string): Promise<GoogleSearchConsoleSitesResult>;
  query(accessToken: string, request: { readonly siteUrl: string; readonly startDate: string; readonly endDate: string; readonly dimensions: readonly GoogleSearchConsoleDimension[]; readonly rowLimit: number }): Promise<GoogleSearchConsoleReportResult>;
}

/** The registry, as this service needs it: the organization's own rows only. */
export interface GoogleSearchConsoleRegistry {
  listForOrganization(organizationId: string): Promise<readonly WebProperty[]>;
  findForOrganization(organizationId: string, key: string): Promise<WebProperty | null>;
}

export interface GoogleSearchConsoleServiceDeps {
  /** Null when the deployment is not fully configured, or its callback origin is not trusted: nothing connects. */
  readonly configured: {
    readonly port: GoogleSearchConsolePort;
    readonly sealer: OrganizationCredentialSealer;
    /** Keys the PKCE verifier derivation. The Search Console key (derived); never GA4's or Workspace's. */
    readonly pkceKey: Uint8Array;
    readonly clientId: string;
  } | null;
  readonly authorize: (principal: GoogleSearchConsolePrincipal, action: 'view' | 'update') => Promise<boolean>;
  readonly repository?: Pick<GoogleSearchConsoleRepository, 'openState' | 'consumeState' | 'grantFacts' | 'sealedCredential' | 'storeOrganizationGrant' | 'recordAttempt' | 'removeCredential'>;
  readonly registry?: GoogleSearchConsoleRegistry;
  readonly now?: () => Date;
  /** Monotonic milliseconds, for the per-review read budget. */
  readonly clock?: () => number;
  readonly randomToken?: () => string;
}

/** The Search Console keys, derived from the GA4 key material. Distinct labels, so never interchangeable. */
export function googleSearchConsoleKeys(keyMaterial: Uint8Array): { readonly sealingKey: Uint8Array; readonly pkceKey: Uint8Array } {
  const derive = (label: string) => new Uint8Array(hkdfSync('sha256', Buffer.from(keyMaterial), Buffer.from('emg-loop-organization-google-grant'), Buffer.from(label), 32));
  return { sealingKey: derive('google-search-console/credential-seal/v1'), pkceKey: derive('google-search-console/pkce-verifier/v1') };
}

export interface GoogleSearchConsoleStatus {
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
  } | null;
}

export type GoogleSearchConsoleReadFailure =
  | 'NOT_PERMITTED'
  | 'NOT_CONFIGURED'
  | 'NOT_CONNECTED'
  | 'CREDENTIAL_UNOPENABLE'
  | 'REFRESH_REFUSED'
  | 'SCOPE_MISSING'
  | 'NOT_FOUND'
  | 'NOT_BOUND'
  | 'BINDING_INVALID'
  | 'SITE_NOT_IN_ACCOUNT'
  | 'SITE_PERMISSION_UNVERIFIED'
  | 'SITES_TRUNCATED'
  | 'BUDGET_EXHAUSTED'
  | GoogleSearchConsoleFailure;

/** One registered property's Search Console binding, checked against the live Sites list. */
export interface GoogleSearchConsoleBinding {
  readonly propertyKey: string;
  readonly propertyLabel: string | null;
  readonly siteUrl: string | null;
  readonly state: 'VERIFIED' | 'NOT_BOUND' | 'BINDING_INVALID' | 'SITE_NOT_IN_ACCOUNT' | 'SITE_PERMISSION_UNVERIFIED' | 'SITES_TRUNCATED';
  readonly permissionLevel: string | null;
}

export type GoogleSearchConsoleBindingsResult =
  | { readonly ok: true; readonly bindings: readonly GoogleSearchConsoleBinding[]; readonly checkedAt: Date }
  | { readonly ok: false; readonly failure: GoogleSearchConsoleReadFailure; readonly bindings: readonly GoogleSearchConsoleBinding[] };

export interface SearchConsoleTotals {
  readonly clicks: number;
  readonly impressions: number;
  readonly ctr: number;
  readonly position: number;
}

export interface SearchConsoleWindowTotals {
  readonly window: '7d' | '28d' | 'prior28d';
  readonly startDate: string;
  readonly endDate: string;
  /** Null: Google returned no row (no final data or no impressions) -- never read as zero. */
  readonly totals: SearchConsoleTotals | null;
}

export interface SearchConsoleBreakdown<K extends 'page' | 'query'> {
  readonly startDate: string;
  readonly endDate: string;
  readonly rows: readonly (Record<K, string> & SearchConsoleTotals)[];
  /** Rows Google returned and Loop did not pass on: pages outside the site, or queries that could identify a person. */
  readonly dropped: number;
  /** Google returned a full page: more rows exist beyond `rowLimit`. */
  readonly possiblyMore: boolean;
  readonly rowLimit: number;
}

export interface GoogleSearchConsoleEvidence {
  readonly site: SearchConsoleSite & { readonly permissionLevel: string };
  readonly windows: readonly SearchConsoleWindowTotals[];
  readonly pages: SearchConsoleBreakdown<'page'> | null;
  readonly queries: SearchConsoleBreakdown<'query'> | null;
  /** Parts that could not be read, as `<part>:<failure>` codes. */
  readonly unread: readonly string[];
  readonly requests: number;
  readonly readAt: Date;
}

export type GoogleSearchConsoleEvidenceResult = { readonly ok: true; readonly evidence: GoogleSearchConsoleEvidence } | { readonly ok: false; readonly failure: GoogleSearchConsoleReadFailure };

const TOKEN_TEXT = /^[A-Za-z0-9_-]{16,512}$/;
const CODE_TEXT = /^[A-Za-z0-9._\/~+-]{8,2048}$/;
const sha256Hex = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const KEY = { organizationId: '', provider: GOOGLE_SEARCH_CONSOLE_CONNECTION.provider, credentialKind: GOOGLE_SEARCH_CONSOLE_CONNECTION.credentialKind };

export class GoogleSearchConsoleService {
  private readonly repository: NonNullable<GoogleSearchConsoleServiceDeps['repository']>;
  private readonly registry: GoogleSearchConsoleRegistry;
  private readonly now: () => Date;
  private readonly clock: () => number;
  private readonly randomToken: () => string;

  constructor(prisma: PrismaClient, private readonly deps: GoogleSearchConsoleServiceDeps) {
    this.repository = deps.repository ?? new GoogleSearchConsoleRepository(prisma);
    this.registry = deps.registry ?? new WebPropertyRepository(prisma);
    this.now = deps.now ?? (() => new Date());
    this.clock = deps.clock ?? (() => performance.now());
    this.randomToken = deps.randomToken ?? (() => randomBytes(32).toString('base64url'));
  }

  async status(principal: GoogleSearchConsolePrincipal): Promise<GoogleSearchConsoleStatus | { readonly permitted: false }> {
    if (!(await this.deps.authorize(principal, 'view'))) return { permitted: false };
    const [facts, canManage] = await Promise.all([this.repository.grantFacts(principal.organizationId), this.deps.authorize(principal, 'update')]);
    return {
      permitted: true,
      configured: this.deps.configured !== null,
      canManage,
      state: stateOf(facts, this.now()),
      connection:
        facts && facts.hasCredential
          ? { connectedAt: facts.connectedAt, connectedByUserId: facts.connectedByUserId, lastAttemptAt: facts.lastAttemptAt, lastSucceededAt: facts.lastSucceededAt, lastFailureClass: facts.lastFailureClass, scopes: facts.scopes }
          : null,
    };
  }

  /** Start a connect: a single-use, session-bound state, and Google's consent URL with a PKCE challenge. */
  async beginConnect(principal: GoogleSearchConsoleSessionPrincipal): Promise<{ readonly kind: 'redirect'; readonly url: string } | { readonly kind: 'return'; readonly outcome: GoogleSearchConsoleOutcome }> {
    if (!(await this.deps.authorize(principal, 'update'))) return { kind: 'return', outcome: 'NOT_PERMITTED' };
    const configured = this.deps.configured;
    if (!configured) return { kind: 'return', outcome: 'NOT_CONFIGURED' };
    const state = this.randomToken();
    const verifier = googleAnalyticsPkceVerifier(configured.pkceKey, state);
    const opened = await this.repository.openState(principal.organizationId, principal.userId, { sessionId: principal.sessionId, stateHash: sha256Hex(state), verifierHash: sha256Hex(verifier), now: this.now() });
    if (opened === 'TOO_MANY_ATTEMPTS') return { kind: 'return', outcome: 'TOO_MANY_ATTEMPTS' };
    return { kind: 'redirect', url: configured.port.authorizationUrl({ state, codeChallenge: googleAnalyticsPkceChallenge(verifier) }) };
  }

  /** Finish a connect from Google's redirect. The state is consumed first, in this session only. */
  async completeConnect(principal: GoogleSearchConsoleSessionPrincipal | null, query: { readonly state?: string | null; readonly code?: string | null; readonly error?: string | null }): Promise<GoogleSearchConsoleOutcome> {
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
    if (sha256Hex(verifier) !== attempt.verifierHash) return 'STATE_INVALID';

    const exchanged = await configured.port.exchangeCode(code, verifier);
    if (!exchanged.ok) return 'FAILED';
    const grant = exchanged.grant;
    // Exactly webmasters.readonly. An accumulated grant is refused whole and NOT revoked.
    const scope = parseGoogleSearchConsoleGrantedScope(grant.scope);
    if (!scope.ok) return scope.reason === 'EXTRA_SCOPES' ? 'EXTRA_SCOPES' : 'GSC_SCOPE_NOT_GRANTED';
    if (!grant.refreshToken) return 'NO_OFFLINE_ACCESS';
    const info = await configured.port.tokenInfo(grant.accessToken);
    if (info?.audience && info.audience !== configured.clientId) return 'WRONG_CLIENT';
    if (info?.scope) {
      const confirmed = parseGoogleSearchConsoleGrantedScope(info.scope);
      if (!confirmed.ok) return confirmed.reason === 'EXTRA_SCOPES' ? 'EXTRA_SCOPES' : 'GSC_SCOPE_NOT_GRANTED';
    }
    const sealed = configured.sealer.seal({ ...KEY, organizationId }, grant.refreshToken);
    await this.repository.storeOrganizationGrant(
      organizationId,
      { sealed, scopes: [GOOGLE_SEARCH_CONSOLE_SCOPE], googleSubjectHash: info?.subject ? sha256Hex(info.subject) : null, now },
      { userId, name: principal.name ?? null },
    );
    // A first read with the access token in hand, so health is real at once. Nothing it returns is stored.
    const listed = await configured.port.listSites(grant.accessToken);
    await this.repository.recordAttempt(organizationId, listed.ok ? { succeeded: true, at: now } : { succeeded: false, at: now, failureClass: listed.failure });
    return 'CONNECTED';
  }

  /** Delete Loop's copy of the credential. Google's grant is deliberately NOT revoked (shared client). */
  async disconnect(principal: GoogleSearchConsolePrincipal): Promise<GoogleSearchConsoleOutcome> {
    if (!(await this.deps.authorize(principal, 'update'))) return 'NOT_PERMITTED';
    const removed = await this.repository.removeCredential(principal.organizationId, { userId: principal.userId, name: principal.name ?? null }, this.now());
    return removed ? 'DISCONNECTED' : 'NOT_CONNECTED';
  }

  /**
   * Every non-retired property of the organization with its recorded Search Console binding, each checked against
   * ONE live Sites list. Exact string equality only; an unbound property stays unbound (nothing is suggested).
   */
  async bindings(principal: GoogleSearchConsolePrincipal): Promise<GoogleSearchConsoleBindingsResult> {
    if (!(await this.deps.authorize(principal, 'view'))) return { ok: false, failure: 'NOT_PERMITTED', bindings: [] };
    const properties = (await this.registry.listForOrganization(principal.organizationId)).filter((p) => p.lifecycle !== 'RETIRED');
    const unchecked = properties.map((p): GoogleSearchConsoleBinding => ({
      propertyKey: p.key,
      propertyLabel: p.label,
      siteUrl: p.searchConsoleSiteUrl,
      state: !p.searchConsoleSiteUrl ? 'NOT_BOUND' : parseSearchConsoleSiteUrl(p.searchConsoleSiteUrl) ? 'SITE_NOT_IN_ACCOUNT' : 'BINDING_INVALID',
      permissionLevel: null,
    }));
    if (!unchecked.some((b) => b.siteUrl && b.state !== 'BINDING_INVALID')) return { ok: true, bindings: unchecked, checkedAt: this.now() };
    const token = await this.accessToken(principal);
    if (!token.ok) return { ok: false, failure: token.failure, bindings: unchecked };
    const listed = await this.deps.configured!.port.listSites(token.accessToken);
    await this.record(principal.organizationId, listed.ok ? null : listed.failure);
    if (!listed.ok) return { ok: false, failure: listed.failure, bindings: unchecked };
    return { ok: true, bindings: unchecked.map((b) => checkBinding(b, listed)), checkedAt: this.now() };
  }

  /**
   * Search Analytics evidence for ONE of the organization's own properties, by key. Bounded: at most
   * SEARCH_CONSOLE_LIMITS.maxRequestsPerReview requests, one page each, within the wall-clock budget.
   */
  async evidence(principal: GoogleSearchConsolePrincipal, propertyKey: string): Promise<GoogleSearchConsoleEvidenceResult> {
    if (!(await this.deps.authorize(principal, 'view'))) return { ok: false, failure: 'NOT_PERMITTED' };
    if (!this.deps.configured) return { ok: false, failure: 'NOT_CONFIGURED' };
    const property = await this.registry.findForOrganization(principal.organizationId, propertyKey);
    if (!property || property.organizationId !== principal.organizationId) return { ok: false, failure: 'NOT_FOUND' };
    if (!property.searchConsoleSiteUrl) return { ok: false, failure: 'NOT_BOUND' };
    const site = parseSearchConsoleSiteUrl(property.searchConsoleSiteUrl);
    if (!site) return { ok: false, failure: 'BINDING_INVALID' };
    const started = this.clock();
    const token = await this.accessToken(principal);
    if (!token.ok) return token;
    const port = this.deps.configured.port;
    const listed = await port.listSites(token.accessToken);
    if (!listed.ok) {
      await this.record(principal.organizationId, listed.failure);
      return { ok: false, failure: listed.failure };
    }
    const checked = checkBinding({ propertyKey: property.key, propertyLabel: property.label, siteUrl: site.siteUrl, state: 'SITE_NOT_IN_ACCOUNT', permissionLevel: null }, listed);
    if (checked.state !== 'VERIFIED') return { ok: false, failure: checked.state as GoogleSearchConsoleReadFailure };

    const now = this.now();
    let requests = 0;
    const unread: string[] = [];
    let lastFailure: string | null = null;
    const read = async (part: string, start: string, end: string, dimensions: readonly GoogleSearchConsoleDimension[], rowLimit: number) => {
      if (requests >= SEARCH_CONSOLE_LIMITS.maxRequestsPerReview || this.clock() - started > SEARCH_CONSOLE_LIMITS.reviewBudgetMs) {
        unread.push(`${part}:BUDGET_EXHAUSTED`);
        return null;
      }
      requests += 1;
      const result = await port.query(token.accessToken, { siteUrl: site.siteUrl, startDate: start, endDate: end, dimensions, rowLimit });
      if (!result.ok) {
        unread.push(`${part}:${result.failure}`);
        lastFailure = result.failure;
        return null;
      }
      return result.report;
    };
    const totalsOf = (report: Awaited<ReturnType<typeof read>>): SearchConsoleTotals | null => {
      const row = report?.rows[0];
      return row ? { clicks: row.clicks, impressions: row.impressions, ctr: row.ctr, position: row.position } : null;
    };

    const w28 = searchConsoleWindowDates(now, '28d');
    const main = await read('totals_28d', w28.startDate, w28.endDate, [], 1);
    if (!main) {
      await this.record(principal.organizationId, lastFailure ?? 'BUDGET_EXHAUSTED');
      return { ok: false, failure: (lastFailure ?? 'BUDGET_EXHAUSTED') as GoogleSearchConsoleReadFailure };
    }
    const windows: SearchConsoleWindowTotals[] = [{ window: '28d', ...w28, totals: totalsOf(main) }];
    const prior = searchConsoleWindowDates(now, '28d', 1);
    const priorReport = await read('totals_prior28d', prior.startDate, prior.endDate, [], 1);
    if (priorReport) windows.push({ window: 'prior28d', ...prior, totals: totalsOf(priorReport) });
    const w7 = searchConsoleWindowDates(now, '7d');
    const r7 = await read('totals_7d', w7.startDate, w7.endDate, [], 1);
    if (r7) windows.push({ window: '7d', ...w7, totals: totalsOf(r7) });

    const limit = SEARCH_CONSOLE_LIMITS.topRows;
    let pages: SearchConsoleBreakdown<'page'> | null = null;
    let queries: SearchConsoleBreakdown<'query'> | null = null;
    // Breakdowns only when the window has impressions: an empty site has nothing to break down.
    if (windows[0]!.totals) {
      const pageReport = await read('pages_28d', w28.startDate, w28.endDate, ['page'], limit);
      if (pageReport) {
        const kept = pageReport.rows.filter((r) => searchConsolePageWithinSite(r.keys[0]!, site));
        pages = { ...w28, rows: kept.map((r) => ({ page: r.keys[0]!, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })), dropped: pageReport.rows.length - kept.length, possiblyMore: pageReport.rows.length >= limit, rowLimit: limit };
      }
      const queryReport = await read('queries_28d', w28.startDate, w28.endDate, ['query'], limit);
      if (queryReport) {
        const kept = queryReport.rows.flatMap((r) => {
          const query = minimizeSearchQuery(r.keys[0]);
          return query ? [{ query, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }] : [];
        });
        queries = { ...w28, rows: kept, dropped: queryReport.rows.length - kept.length, possiblyMore: queryReport.rows.length >= limit, rowLimit: limit };
      }
    }
    await this.record(principal.organizationId, null);
    return { ok: true, evidence: { site: { ...site, permissionLevel: checked.permissionLevel! }, windows, pages, queries, unread, requests, readAt: now } };
  }

  /** An access token for one read, in memory only. */
  private async accessToken(principal: GoogleSearchConsolePrincipal): Promise<{ readonly ok: true; readonly accessToken: string } | { readonly ok: false; readonly failure: GoogleSearchConsoleReadFailure }> {
    if (!(await this.deps.authorize(principal, 'view'))) return { ok: false, failure: 'NOT_PERMITTED' };
    const configured = this.deps.configured;
    if (!configured) return { ok: false, failure: 'NOT_CONFIGURED' };
    const { organizationId } = principal;
    const sealed = await this.repository.sealedCredential(organizationId);
    if (!sealed) return { ok: false, failure: 'NOT_CONNECTED' };
    let refreshToken: string;
    try {
      refreshToken = configured.sealer.open({ ...KEY, organizationId }, sealed);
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
    if (refreshed.grant.scope !== null && !refreshed.grant.scope.split(/\s+/).includes(GOOGLE_SEARCH_CONSOLE_SCOPE)) {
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

/** One binding against the Sites list: the exact string, with a readable permission. */
function checkBinding(b: GoogleSearchConsoleBinding, listed: Extract<GoogleSearchConsoleSitesResult, { ok: true }>): GoogleSearchConsoleBinding {
  if (!b.siteUrl || b.state === 'BINDING_INVALID') return b;
  const entry = listed.sites.find((s) => s.siteUrl === b.siteUrl);
  if (!entry) return { ...b, state: listed.truncated ? 'SITES_TRUNCATED' : 'SITE_NOT_IN_ACCOUNT', permissionLevel: null };
  if (!searchConsolePermissionReadable(entry.permissionLevel)) return { ...b, state: 'SITE_PERMISSION_UNVERIFIED', permissionLevel: entry.permissionLevel };
  return { ...b, state: 'VERIFIED', permissionLevel: entry.permissionLevel };
}

function stateOf(facts: OrganizationGoogleGrantFacts | null, now: Date): GoogleSearchConsoleStatus['state'] {
  if (facts && facts.hasCredential && facts.status === 'PENDING' && !facts.lastAttemptAt) return 'PENDING_FIRST_READ';
  if (facts && facts.hasCredential && facts.lastFailureClass) return 'FAILING';
  return organizationConnectionState(facts, now);
}
