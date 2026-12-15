// The Google Search Console (GSC) organization connection: its scope, its deployment configuration, the
// rules for a registered site binding, and the minimization applied to Search Analytics rows before any of
// them reaches a model. PURE -- no I/O, no process, no clock.
//
// WHAT IT IS. An ORGANIZATION-owned, read-only connection, separate from the GA4 one: its own consent, its own
// provider_connections row (`google_search_console`/ANALYTICS), its own sealed refresh token and its own sealing
// key (derived from the GA4 key material with a distinct label -- see the database service), and exactly ONE scope,
// `webmasters.readonly`. It is never a person's Workspace connection.
//
// IT REUSES THE WORKSPACE OAUTH CLIENT ("EMG Loop Web"), like GA4. Because the client is shared, a Google grant
// revoke issued for any of the three connections could end the others -- so this connection never revokes at
// Google, and the Workspace connection skips its revoke for a Google account known to hold this credential.
//
// THE CALLBACK ORIGIN follows the GA4 rule exactly (one rule for this deploy's origin): production is always
// https://app.emgloop.com; a deploy preview uses the alias Netlify stamped into the build; nothing reads a request
// Host. Only the path differs: /api/integrations/google-search-console/callback.
//
// SITES. A Search Console site is either a Domain property (`sc-domain:example.com`) or a URL-prefix property
// (`https://www.example.com/`). Loop reads ONLY a site recorded on the organization's own web_properties row, and
// only when the connected Google account's live Sites list holds that EXACT string with a verified permission.
// Nothing is matched by similarity, and a row Google returns for a page outside the site is dropped.

import { GOOGLE_ENVIRONMENT } from './google-environment';
import { GOOGLE_ANALYTICS_ENVIRONMENT, resolveGoogleAnalyticsOrigin, type GoogleAnalyticsDeployMetadata, type GoogleAnalyticsOrigin } from './google-analytics';
import { parseSealingKey } from './sealing-key';

/** The one Google scope this connection requests and the only one a stored GSC credential may carry. */
export const GOOGLE_SEARCH_CONSOLE_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

/** The one callback route. */
export const GOOGLE_SEARCH_CONSOLE_CALLBACK_PATH = '/api/integrations/google-search-console/callback';

/** Where the organization's GSC connection lives (provider_connections); the same key website evidence declares. */
export const GOOGLE_SEARCH_CONSOLE_CONNECTION = Object.freeze({ provider: 'google_search_console', category: 'ANALYTICS' as const, credentialKind: 'OAUTH_REFRESH_TOKEN' });

export type GoogleSearchConsoleEnvironment =
  | {
      readonly state: 'CONFIGURED';
      readonly clientId: string;
      readonly clientSecret: string;
      /** The GA4 key material. The GSC sealing and PKCE keys are DERIVED from it under their own label. */
      readonly keyMaterial: Uint8Array;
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

/** The callback origin for THIS deploy: the GA4 origin rule, with the Search Console path. */
export function resolveGoogleSearchConsoleOrigin(metadata: GoogleAnalyticsDeployMetadata, overrideRaw: string | null | undefined): GoogleAnalyticsOrigin {
  // A preview's branch-scoped setting, when one is needed, is the same origin override GA4 uses: one origin per deploy.
  return resolveGoogleAnalyticsOrigin(metadata, overrideRaw, GOOGLE_SEARCH_CONSOLE_CALLBACK_PATH);
}

/**
 * Read the GSC configuration: the shared Workspace client and the GA4 key material. No Search Console-only
 * secret exists. A missing value is NOT_CONFIGURED; a malformed one is INVALID; either way nothing connects.
 */
export function readGoogleSearchConsoleEnvironment(source: Readonly<Record<string, string | undefined>>, metadata: GoogleAnalyticsDeployMetadata): GoogleSearchConsoleEnvironment {
  const origin = resolveGoogleSearchConsoleOrigin(metadata, source[GOOGLE_ANALYTICS_ENVIRONMENT.redirectOrigin]);
  const clientId = (source[GOOGLE_ENVIRONMENT.clientId] ?? '').trim();
  const clientSecret = (source[GOOGLE_ENVIRONMENT.clientSecret] ?? '').trim();
  const key = (source[GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey] ?? '').trim();
  const missing = [
    [GOOGLE_ENVIRONMENT.clientId, clientId],
    [GOOGLE_ENVIRONMENT.clientSecret, clientSecret],
    [GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey, key],
  ].filter(([, v]) => v === '').map(([n]) => n as string);
  if (missing.length > 0) return { state: 'NOT_CONFIGURED', problems: missing, origin };
  const keyMaterial = parseSealingKey(key);
  const invalid = ([CLIENT_ID.test(clientId) ? null : GOOGLE_ENVIRONMENT.clientId, SECRET.test(clientSecret) ? null : GOOGLE_ENVIRONMENT.clientSecret, keyMaterial ? null : GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey] as (string | null)[]).filter(
    (n): n is string => n !== null,
  );
  if (invalid.length > 0 || !keyMaterial) return { state: 'INVALID', problems: invalid, origin };
  return { state: 'CONFIGURED', clientId, clientSecret, keyMaterial, origin };
}

export type GoogleSearchConsoleGrantedScope = { readonly ok: true } | { readonly ok: false; readonly reason: 'MISSING' | 'GSC_SCOPE_NOT_GRANTED' | 'EXTRA_SCOPES' };

/**
 * A GSC grant is stored only when Google reports EXACTLY `webmasters.readonly`. Anything wider (an accumulated
 * Workspace or GA4 grant) is refused whole and nothing is stored -- and it is NOT revoked (shared client).
 */
export function parseGoogleSearchConsoleGrantedScope(scope: unknown): GoogleSearchConsoleGrantedScope {
  if (typeof scope !== 'string' || scope.trim() === '') return { ok: false, reason: 'MISSING' };
  const granted = new Set(scope.trim().split(/\s+/));
  if (!granted.has(GOOGLE_SEARCH_CONSOLE_SCOPE)) return { ok: false, reason: 'GSC_SCOPE_NOT_GRANTED' };
  if (granted.size !== 1) return { ok: false, reason: 'EXTRA_SCOPES' };
  return { ok: true };
}

// --- Sites ---------------------------------------------------------------------------------------------------

export type SearchConsoleSite =
  | { readonly kind: 'DOMAIN'; readonly siteUrl: string; readonly domain: string }
  | { readonly kind: 'URL_PREFIX'; readonly siteUrl: string; readonly host: string };

const DOMAIN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * A Search Console site identifier exactly as Google writes it, or null. `sc-domain:<lowercase domain>`, or an
 * http(s) URL prefix with no credentials, query or fragment that ends in `/`. The string is never rewritten: a
 * binding matches Google's Sites list byte for byte or not at all.
 */
export function parseSearchConsoleSiteUrl(raw: unknown): SearchConsoleSite | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 300 || raw.trim() !== raw) return null;
  if (raw.startsWith('sc-domain:')) {
    const domain = raw.slice('sc-domain:'.length);
    return DOMAIN.test(domain) ? { kind: 'DOMAIN', siteUrl: raw, domain } : null;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.search || url.hash || url.port) return null;
  if (!raw.endsWith('/') || url.href !== raw || !DOMAIN.test(url.hostname)) return null;
  return { kind: 'URL_PREFIX', siteUrl: raw, host: url.hostname };
}

/** Whether a page URL Google reported lies inside the site. A row outside it is dropped, never shown or sent. */
export function searchConsolePageWithinSite(page: string, site: SearchConsoleSite): boolean {
  let url: URL;
  try {
    url = new URL(page);
  } catch {
    return false;
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return false;
  if (site.kind === 'URL_PREFIX') return page.startsWith(site.siteUrl);
  const host = url.hostname.toLowerCase();
  return host === site.domain || host.endsWith(`.${site.domain}`);
}

/** Google's permission levels. Only these four exist; `siteUnverifiedUser` cannot read data. */
export const SEARCH_CONSOLE_PERMISSION_LEVELS = ['siteOwner', 'siteFullUser', 'siteRestrictedUser', 'siteUnverifiedUser'] as const;
export type SearchConsolePermissionLevel = (typeof SEARCH_CONSOLE_PERMISSION_LEVELS)[number];

export function searchConsolePermissionReadable(level: unknown): boolean {
  return level === 'siteOwner' || level === 'siteFullUser' || level === 'siteRestrictedUser';
}

// --- Windows -------------------------------------------------------------------------------------------------

/**
 * Search Console reports days in Pacific Time, and recent days are not final for roughly two to three days. A
 * review reads windows that END three days before today (PT), with `dataState: final`: the newest days are
 * deliberately left out rather than shown partial.
 */
export const SEARCH_CONSOLE_TIME_ZONE = 'America/Los_Angeles';
export const SEARCH_CONSOLE_END_LAG_DAYS = 3;
export const SEARCH_CONSOLE_WINDOWS = Object.freeze({ '7d': 7, '28d': 28 } as const);
export type SearchConsoleWindow = keyof typeof SEARCH_CONSOLE_WINDOWS;

/** The calendar date `daysBefore` days before `now`'s date in `timeZone`, YYYY-MM-DD. */
export function calendarDateInZone(now: Date, timeZone: string, daysBefore: number): string {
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

/** [start, end] inclusive for a window ending SEARCH_CONSOLE_END_LAG_DAYS before today (PT), shifted back `offsetWindows` whole windows. */
export function searchConsoleWindowDates(now: Date, window: SearchConsoleWindow, offsetWindows = 0): { readonly startDate: string; readonly endDate: string } {
  const days = SEARCH_CONSOLE_WINDOWS[window];
  const endBefore = SEARCH_CONSOLE_END_LAG_DAYS + offsetWindows * days;
  return { startDate: calendarDateInZone(now, SEARCH_CONSOLE_TIME_ZONE, endBefore + days - 1), endDate: calendarDateInZone(now, SEARCH_CONSOLE_TIME_ZONE, endBefore) };
}

// --- Minimization ---------------------------------------------------------------------------------------------

/**
 * Query text is sent to the review model LIVE and never stored by Loop as data. Google already omits rare
 * ("anonymized") queries; Loop additionally drops any query that could carry a person's details: an email
 * address, a phone-like or long digit run, a URL, or anything over 100 characters. Null means "dropped".
 */
export function minimizeSearchQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const q = raw.replace(/\s+/g, ' ').trim();
  if (q === '' || q.length > 100) return null;
  if (!/\p{L}/u.test(q)) return null;
  if (/@/.test(q)) return null;
  // Six or more digits once spaces and phone punctuation are removed: a phone number, account or order number.
  if (/\d{6,}/.test(q.replace(/[\s().+-]/g, ''))) return null;
  if (/(https?:\/\/|www\.)/i.test(q)) return null;
  return q;
}

/** Limits for one review's Search Analytics reads. Every read is one request; nothing pages beyond these. */
export const SEARCH_CONSOLE_LIMITS = Object.freeze({
  /** Rows per page/query breakdown sent to the model (Google sorts by clicks, descending). */
  topRows: 25,
  /** Maximum Search Analytics requests one review may make. */
  maxRequestsPerReview: 6,
  /** Wall-clock budget for all of one review's Search Console reads. */
  reviewBudgetMs: 25_000,
  /** Maximum Sites list entries considered. */
  maxSites: 1000,
});

// --- Outcomes -------------------------------------------------------------------------------------------------

/** Outcomes of a connect, callback or disconnect: codes, never Google's text. */
export const GOOGLE_SEARCH_CONSOLE_OUTCOMES = [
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
  'GSC_SCOPE_NOT_GRANTED',
  'NO_OFFLINE_ACCESS',
  'WRONG_CLIENT',
  'FAILED',
] as const;
export type GoogleSearchConsoleOutcome = (typeof GOOGLE_SEARCH_CONSOLE_OUTCOMES)[number];

export function isGoogleSearchConsoleOutcome(value: unknown): value is GoogleSearchConsoleOutcome {
  return typeof value === 'string' && (GOOGLE_SEARCH_CONSOLE_OUTCOMES as readonly string[]).includes(value);
}
