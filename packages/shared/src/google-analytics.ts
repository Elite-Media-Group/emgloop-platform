// The Google Analytics 4 (GA4) organization connection: its scope, its deployment configuration and
// the ONE rule for its OAuth callback origin. PURE -- no I/O, no process, no clock.
//
// WHAT IT IS. An ORGANIZATION-owned, read-only connection: one administrator consents once, with
// `analytics.readonly` and nothing else, and Loop reads aggregate sessions, users and page views for
// the GA4 properties of ONE configured Analytics account. It is not a person's Workspace connection
// and never shares its credential, its sealing key or its scope set.
//
// IT REUSES THE WORKSPACE OAUTH CLIENT. The client id and secret are the Google Workspace ones
// (`GOOGLE_ENVIRONMENT`, read here by reference so that file stays the one place their names are
// written). Because the client is shared, a Google grant revoke issued for either connection would
// end BOTH -- so the GA4 connection never revokes at Google, and the Workspace connection skips its
// revoke for a Google account known to hold the GA4 credential.
//
//   LOOP_GOOGLE_ANALYTICS_TOKEN_KEY         32 random bytes, base64. SECRET: seals the GA4 refresh token.
//   GOOGLE_ANALYTICS_ACCOUNT_ID             the numeric Analytics account whose properties may be read.
//   GOOGLE_ANALYTICS_OAUTH_REDIRECT_ORIGIN  optional, PREVIEW ONLY: the origin a deploy preview's
//                                           callback is registered at. Ignored in production, and
//                                           ignored in a preview whose own trusted Netlify metadata
//                                           names a different origin (a stale value for an old alias).
//
// THE CALLBACK ORIGIN NEVER COMES FROM A REQUEST. Production is always the canonical origin. A preview
// uses the alias Netlify stamped into the build (deploy-metadata), never the Host header.

import { GOOGLE_ENVIRONMENT } from './google-environment';
import { oauthRedirectUri } from './oauth-redirect';
import { parseSealingKey } from './sealing-key';

/** The one Google scope this connection requests and the only one a stored GA4 credential may carry. */
export const GOOGLE_ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';

/** The one callback route. */
export const GOOGLE_ANALYTICS_CALLBACK_PATH = '/api/integrations/google-analytics/callback';

/** The production application origin. A production deploy uses this and nothing else. */
export const GOOGLE_ANALYTICS_PRODUCTION_ORIGIN = 'https://app.emgloop.com';

/** Where the organization's GA4 connection lives (provider_connections), shared with website evidence. */
export const GOOGLE_ANALYTICS_CONNECTION = Object.freeze({ provider: 'ga4', category: 'ANALYTICS' as const, credentialKind: 'OAUTH_REFRESH_TOKEN' });

/** The GA4-only variable names. The client id and secret are the Workspace client's (by reference). */
export const GOOGLE_ANALYTICS_ENVIRONMENT = Object.freeze({
  tokenKey: 'LOOP_GOOGLE_ANALYTICS_TOKEN_KEY',
  accountId: 'GOOGLE_ANALYTICS_ACCOUNT_ID',
  redirectOrigin: 'GOOGLE_ANALYTICS_OAUTH_REDIRECT_ORIGIN',
} as const);

/** Netlify's deploy facts, stamped into the server bundle at build time (never read from a request). */
export interface GoogleAnalyticsDeployMetadata {
  /** 'production' | 'deploy-preview' | 'branch-deploy' | 'local'. */
  readonly context: string;
  /** Netlify DEPLOY_PRIME_URL: the deploy's stable alias, e.g. https://<alias>--<site>.netlify.app. */
  readonly primeUrl: string | null;
  readonly deployId: string | null;
  readonly branch: string | null;
  readonly siteName: string | null;
}

export type GoogleAnalyticsOriginBasis = 'PRODUCTION_CANONICAL' | 'PREVIEW_DEPLOY_METADATA' | 'PREVIEW_OVERRIDE_MATCHING_BRANCH' | 'LOCAL_OVERRIDE';

/** Why a configured override was not used. */
export type GoogleAnalyticsOverrideNote = 'NONE' | 'IGNORED_IN_PRODUCTION' | 'IGNORED_STALE' | 'IGNORED_INVALID';

export type GoogleAnalyticsOrigin =
  | {
      readonly ok: true;
      readonly origin: string;
      readonly redirectUri: string;
      readonly basis: GoogleAnalyticsOriginBasis;
      readonly override: GoogleAnalyticsOverrideNote;
    }
  | {
      readonly ok: false;
      readonly reason: 'UNTRUSTED_CONTEXT' | 'PREVIEW_ORIGIN_UNKNOWN';
      readonly override: GoogleAnalyticsOverrideNote;
      /** The exact branch-scoped setting that would make this preview work, when it can be named. */
      readonly requiredSetting: { readonly key: string; readonly context: 'deploy-preview'; readonly branch: string; readonly value: string } | null;
    };

const SITE_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ALIAS = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The https origin of `<alias>--<site>.netlify.app`, or null when `url` is not exactly that shape. */
export function netlifyPreviewOrigin(url: string | null | undefined, siteName: string | null | undefined): string | null {
  if (!url || !siteName || !SITE_NAME.test(siteName)) return null;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash) return null;
  if (parsed.pathname !== '/' && parsed.pathname !== '') return null;
  const suffix = `--${siteName}.netlify.app`;
  const host = parsed.hostname.toLowerCase();
  if (!host.endsWith(suffix)) return null;
  const alias = host.slice(0, -suffix.length);
  return ALIAS.test(alias) ? `https://${host}` : null;
}

/** Netlify's branch alias label for a branch name (lowercased, non-alphanumerics to hyphens). */
export function netlifyBranchAlias(branch: string): string | null {
  const label = branch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '');
  return label && ALIAS.test(label) ? label : null;
}

/**
 * The callback origin for THIS deploy.
 *
 *   production       always https://app.emgloop.com; any override is ignored.
 *   deploy-preview   the alias in Netlify's build metadata. An override that names a different origin is
 *                    stale and ignored. With no trusted alias, only an override naming this branch's
 *                    alias is accepted; otherwise the connection fails closed and the exact branch-scoped
 *                    setting is reported.
 *   local            only an http://localhost override (a separate development client).
 *   anything else    (branch-deploy included) fails closed: previews only.
 */
export function resolveGoogleAnalyticsOrigin(
  metadata: GoogleAnalyticsDeployMetadata,
  overrideRaw: string | null | undefined,
  /** The callback route on the decided origin. The Search Console connection shares the origin rule, not the path. */
  callbackPath: string = GOOGLE_ANALYTICS_CALLBACK_PATH,
): GoogleAnalyticsOrigin {
  const override = typeof overrideRaw === 'string' && overrideRaw.trim() !== '' ? overrideRaw.trim().replace(/\/+$/, '') : null;
  const ok = (origin: string, basis: GoogleAnalyticsOriginBasis, note: GoogleAnalyticsOverrideNote): GoogleAnalyticsOrigin => {
    const redirectUri = oauthRedirectUri(origin, callbackPath);
    return redirectUri ? { ok: true, origin, redirectUri, basis, override: note } : { ok: false, reason: 'PREVIEW_ORIGIN_UNKNOWN', override: note, requiredSetting: null };
  };

  if (metadata.context === 'production') {
    return ok(GOOGLE_ANALYTICS_PRODUCTION_ORIGIN, 'PRODUCTION_CANONICAL', override ? 'IGNORED_IN_PRODUCTION' : 'NONE');
  }

  if (metadata.context === 'deploy-preview') {
    const site = metadata.siteName;
    const trusted = netlifyPreviewOrigin(metadata.primeUrl, site);
    const overrideOrigin = override ? netlifyPreviewOrigin(override, site) : null;
    if (trusted) {
      if (!override) return ok(trusted, 'PREVIEW_DEPLOY_METADATA', 'NONE');
      if (overrideOrigin === trusted) return ok(trusted, 'PREVIEW_DEPLOY_METADATA', 'NONE');
      return ok(trusted, 'PREVIEW_DEPLOY_METADATA', overrideOrigin ? 'IGNORED_STALE' : 'IGNORED_INVALID');
    }
    const alias = metadata.branch ? netlifyBranchAlias(metadata.branch) : null;
    const branchOrigin = alias && site && SITE_NAME.test(site) ? `https://${alias}--${site}.netlify.app` : null;
    if (branchOrigin && overrideOrigin === branchOrigin) return ok(branchOrigin, 'PREVIEW_OVERRIDE_MATCHING_BRANCH', 'NONE');
    return {
      ok: false,
      reason: 'PREVIEW_ORIGIN_UNKNOWN',
      override: !override ? 'NONE' : overrideOrigin ? 'IGNORED_STALE' : 'IGNORED_INVALID',
      requiredSetting:
        branchOrigin && metadata.branch
          ? { key: GOOGLE_ANALYTICS_ENVIRONMENT.redirectOrigin, context: 'deploy-preview', branch: metadata.branch, value: branchOrigin }
          : null,
    };
  }

  if (metadata.context === 'local' && override) {
    try {
      const url = new URL(override);
      if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return ok(url.origin, 'LOCAL_OVERRIDE', 'NONE');
    } catch {
      // fall through
    }
    return { ok: false, reason: 'UNTRUSTED_CONTEXT', override: 'IGNORED_INVALID', requiredSetting: null };
  }

  return { ok: false, reason: 'UNTRUSTED_CONTEXT', override: override ? 'IGNORED_INVALID' : 'NONE', requiredSetting: null };
}

export type GoogleAnalyticsEnvironmentSource = Readonly<Record<string, string | undefined>>;

export type GoogleAnalyticsEnvironment =
  | {
      readonly state: 'CONFIGURED';
      readonly clientId: string;
      readonly clientSecret: string;
      readonly tokenKey: Uint8Array;
      readonly accountId: string;
      readonly origin: GoogleAnalyticsOrigin;
    }
  | {
      readonly state: 'NOT_CONFIGURED' | 'INVALID';
      /** Which named setting is missing or malformed (names only, never values). */
      readonly problems: readonly string[];
      readonly origin: GoogleAnalyticsOrigin;
    };

const CLIENT_ID = /^[A-Za-z0-9._-]{8,200}\.apps\.googleusercontent\.com$/;
const SECRET = /^[\x21-\x7e]{8,512}$/;
const ACCOUNT_ID = /^[0-9]{1,20}$/;

/**
 * Read the GA4 configuration out of a source the caller is entitled to read. A missing value is
 * NOT_CONFIGURED; a malformed one is INVALID. Either way nothing connects. Values never leave this
 * function except into the configured result. The origin is resolved even when unconfigured, so the
 * admin page can say what the callback would be.
 */
export function readGoogleAnalyticsEnvironment(source: GoogleAnalyticsEnvironmentSource, metadata: GoogleAnalyticsDeployMetadata): GoogleAnalyticsEnvironment {
  const origin = resolveGoogleAnalyticsOrigin(metadata, source[GOOGLE_ANALYTICS_ENVIRONMENT.redirectOrigin]);
  const clientId = (source[GOOGLE_ENVIRONMENT.clientId] ?? '').trim();
  const clientSecret = (source[GOOGLE_ENVIRONMENT.clientSecret] ?? '').trim();
  const key = (source[GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey] ?? '').trim();
  const accountId = (source[GOOGLE_ANALYTICS_ENVIRONMENT.accountId] ?? '').trim();
  const missing = [
    [GOOGLE_ENVIRONMENT.clientId, clientId],
    [GOOGLE_ENVIRONMENT.clientSecret, clientSecret],
    [GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey, key],
    [GOOGLE_ANALYTICS_ENVIRONMENT.accountId, accountId],
  ].filter(([, v]) => v === '').map(([n]) => n as string);
  if (missing.length > 0) return { state: 'NOT_CONFIGURED', problems: missing, origin };
  const sealingKey = parseSealingKey(key);
  const invalid = ([
    CLIENT_ID.test(clientId) ? null : GOOGLE_ENVIRONMENT.clientId,
    SECRET.test(clientSecret) ? null : GOOGLE_ENVIRONMENT.clientSecret,
    sealingKey ? null : GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey,
    ACCOUNT_ID.test(accountId) ? null : GOOGLE_ANALYTICS_ENVIRONMENT.accountId,
  ] as (string | null)[]).filter((n): n is string => n !== null);
  if (invalid.length > 0 || !sealingKey) return { state: 'INVALID', problems: invalid, origin };
  return { state: 'CONFIGURED', clientId, clientSecret, tokenKey: sealingKey, accountId, origin };
}

export type GoogleAnalyticsGrantedScope =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'MISSING' | 'GA_SCOPE_NOT_GRANTED' | 'EXTRA_SCOPES' };

/**
 * A GA4 grant is stored only when Google reports EXACTLY `analytics.readonly`. A token reporting any
 * other scope (an accumulated Workspace grant, for instance) is refused whole and nothing is stored --
 * and it is NOT revoked, because revoking would end the person's Workspace grant on the shared client.
 */
export function parseGoogleAnalyticsGrantedScope(scope: unknown): GoogleAnalyticsGrantedScope {
  if (typeof scope !== 'string' || scope.trim() === '') return { ok: false, reason: 'MISSING' };
  const granted = new Set(scope.trim().split(/\s+/));
  if (!granted.has(GOOGLE_ANALYTICS_SCOPE)) return { ok: false, reason: 'GA_SCOPE_NOT_GRANTED' };
  if (granted.size !== 1) return { ok: false, reason: 'EXTRA_SCOPES' };
  return { ok: true };
}

/** The reporting windows the admin may pick: complete days ending yesterday, in the property's zone. */
export const GOOGLE_ANALYTICS_WINDOWS = Object.freeze({ '7d': 7, '28d': 28, '90d': 90 } as const);
export type GoogleAnalyticsWindow = keyof typeof GOOGLE_ANALYTICS_WINDOWS;

export function parseGoogleAnalyticsWindow(raw: unknown): GoogleAnalyticsWindow {
  return typeof raw === 'string' && Object.prototype.hasOwnProperty.call(GOOGLE_ANALYTICS_WINDOWS, raw) ? (raw as GoogleAnalyticsWindow) : '28d';
}

/** A GA4 property resource name, `properties/<digits>`; null for anything else. */
export function parseGoogleAnalyticsPropertyName(raw: unknown): string | null {
  return typeof raw === 'string' && /^properties\/[0-9]{1,20}$/.test(raw) ? raw : null;
}

/** Outcomes of a connect, callback or disconnect: codes, never Google's text. */
export const GOOGLE_ANALYTICS_OUTCOMES = [
  'CONNECTED',
  'DISCONNECTED',
  'NOT_CONNECTED',
  'NOT_PERMITTED',
  'NOT_CONFIGURED',
  'ORIGIN_UNAVAILABLE',
  'WRONG_ORIGIN',
  'DATABASE_AUTHORIZATION_REQUIRED',
  'TOO_MANY_ATTEMPTS',
  'STATE_INVALID',
  'DECLINED',
  'INVALID_REQUEST',
  'EXTRA_SCOPES',
  'GA_SCOPE_NOT_GRANTED',
  'NO_OFFLINE_ACCESS',
  'WRONG_CLIENT',
  'FAILED',
] as const;
export type GoogleAnalyticsOutcome = (typeof GOOGLE_ANALYTICS_OUTCOMES)[number];

export function isGoogleAnalyticsOutcome(value: unknown): value is GoogleAnalyticsOutcome {
  return typeof value === 'string' && (GOOGLE_ANALYTICS_OUTCOMES as readonly string[]).includes(value);
}
