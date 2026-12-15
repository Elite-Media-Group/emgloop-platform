// Google Search Console: the read-only adapter. Every call is a READ; nothing here writes to Google.
//
//   - the authorization URL: `webmasters.readonly` ONLY, offline, PKCE (S256), no incremental accumulation
//     (`include_granted_scopes=false`), so a Workspace or GA4 grant is never folded in -- the GA4 builder, which
//     takes its scope as a parameter;
//   - the Sites list (one response; Google does not page it), bounded and strictly parsed;
//   - Search Analytics `query`: one request per breakdown, ONE page of at most `rowLimit` rows (Google sorts by
//     clicks, descending), `type: web`, `dataState: final`.
//
// Parsing is strict and honest: a body that is not what Google documents is MALFORMED, a metric is never
// invented, and an empty response is EMPTY, not zero. No token, no response text and no error message leaves
// this file; failures are codes. The fetch is injected -- the caller hardens it (no-store, redirect: 'error').

import { googleAnalyticsAuthorizationUrl, googleAnalyticsErrorClass, googleApiCall, type GoogleAnalyticsCallOptions, type GoogleAnalyticsFailure } from '../google-analytics/ga4';

export const GOOGLE_SEARCH_CONSOLE_ENDPOINTS = Object.freeze({
  sites: 'https://searchconsole.googleapis.com/webmasters/v3/sites',
});

/** Google's own ceiling for one Search Analytics page. A review asks for far fewer (top rows only). */
export const GOOGLE_SEARCH_CONSOLE_MAX_ROW_LIMIT = 25_000;

export type GoogleSearchConsoleFailure = GoogleAnalyticsFailure;

export interface GoogleSearchConsoleAuthorizationRequest {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly scope: string;
  readonly state: string;
  readonly codeChallenge: string;
}

/** The consent URL: one scope, offline, PKCE S256, consent shown, no accumulation of earlier grants. */
export function googleSearchConsoleAuthorizationUrl(request: GoogleSearchConsoleAuthorizationRequest): string {
  return googleAnalyticsAuthorizationUrl(request);
}

const bearer = (accessToken: string) => ({ authorization: `Bearer ${accessToken}`, accept: 'application/json' });

// --- Sites ----------------------------------------------------------------------------------------------------

export interface GoogleSearchConsoleSiteEntry {
  /** Exactly as Google wrote it: `sc-domain:example.com` or `https://www.example.com/`. */
  readonly siteUrl: string;
  readonly permissionLevel: string;
}

export type GoogleSearchConsoleSitesResult =
  | { readonly ok: true; readonly sites: readonly GoogleSearchConsoleSiteEntry[]; readonly truncated: boolean }
  | { readonly ok: false; readonly failure: GoogleSearchConsoleFailure };

const PERMISSION = /^site[A-Za-z]{3,40}$/;

/** The Sites list body. Null when it is not what Google documents. */
export function parseGoogleSearchConsoleSites(payload: unknown, maxSites: number): { readonly sites: readonly GoogleSearchConsoleSiteEntry[]; readonly truncated: boolean } | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const entries = (payload as { siteEntry?: unknown }).siteEntry;
  if (entries === undefined) return { sites: [], truncated: false };
  if (!Array.isArray(entries)) return null;
  const sites: GoogleSearchConsoleSiteEntry[] = [];
  const seen = new Set<string>();
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') return null;
    const e = raw as Record<string, unknown>;
    if (typeof e.siteUrl !== 'string' || e.siteUrl === '' || e.siteUrl.length > 300) return null;
    if (typeof e.permissionLevel !== 'string' || !PERMISSION.test(e.permissionLevel)) return null;
    if (seen.has(e.siteUrl)) continue;
    seen.add(e.siteUrl);
    if (sites.length >= maxSites) return { sites, truncated: true };
    sites.push({ siteUrl: e.siteUrl, permissionLevel: e.permissionLevel });
  }
  return { sites, truncated: false };
}

/** Every site the connected Google account can see, with its permission level. */
export async function listGoogleSearchConsoleSites(options: GoogleAnalyticsCallOptions & { readonly accessToken: string; readonly maxSites: number }): Promise<GoogleSearchConsoleSitesResult> {
  const result = await googleApiCall(options, GOOGLE_SEARCH_CONSOLE_ENDPOINTS.sites, { method: 'GET', headers: bearer(options.accessToken) });
  if (typeof result === 'string') return { ok: false, failure: result };
  if (result.status !== 200) return { ok: false, failure: googleAnalyticsErrorClass(result.status, result.payload) };
  const parsed = parseGoogleSearchConsoleSites(result.payload, options.maxSites);
  return parsed ? { ok: true, ...parsed } : { ok: false, failure: 'MALFORMED' };
}

// --- Search Analytics -------------------------------------------------------------------------------------------

export type GoogleSearchConsoleDimension = 'page' | 'query';

export interface GoogleSearchConsoleRow {
  /** One key per requested dimension, in order. Empty for a totals request. */
  readonly keys: readonly string[];
  readonly clicks: number;
  readonly impressions: number;
  /** 0..1, as Google reports it. */
  readonly ctr: number;
  /** Average topmost position; 1 is the top. */
  readonly position: number;
}

export interface GoogleSearchConsoleReport {
  readonly rows: readonly GoogleSearchConsoleRow[];
  /** Google's own word for how rows were aggregated (`byProperty`, `byPage`, ...), when it said. */
  readonly aggregation: string | null;
}

export type GoogleSearchConsoleReportResult = { readonly ok: true; readonly report: GoogleSearchConsoleReport } | { readonly ok: false; readonly failure: GoogleSearchConsoleFailure };

const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** A Search Analytics response for `dimensions`. Null when malformed: a row with the wrong keys, or a metric out of range. */
export function parseGoogleSearchConsoleReport(payload: unknown, dimensions: readonly GoogleSearchConsoleDimension[], rowLimit: number): GoogleSearchConsoleReport | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const p = payload as { rows?: unknown; responseAggregationType?: unknown };
  if (p.rows !== undefined && !Array.isArray(p.rows)) return null;
  const rawRows = (p.rows as unknown[] | undefined) ?? [];
  if (rawRows.length > rowLimit) return null;
  if (dimensions.length === 0 && rawRows.length > 1) return null;
  const rows: GoogleSearchConsoleRow[] = [];
  for (const raw of rawRows) {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const keys = r.keys === undefined ? [] : r.keys;
    if (!Array.isArray(keys) || keys.length !== dimensions.length || !keys.every((k) => typeof k === 'string' && k.length <= 2048)) return null;
    const clicks = num(r.clicks);
    const impressions = num(r.impressions);
    const ctr = num(r.ctr);
    const position = num(r.position);
    if (clicks === null || impressions === null || ctr === null || position === null) return null;
    if (!Number.isInteger(clicks) || !Number.isInteger(impressions) || clicks > impressions || ctr > 1) return null;
    rows.push({ keys: keys as string[], clicks, impressions, ctr, position });
  }
  const aggregation = typeof p.responseAggregationType === 'string' && /^[A-Za-z]{1,40}$/.test(p.responseAggregationType) ? p.responseAggregationType : null;
  return { rows, aggregation };
}

/** One Search Analytics page for one site: Google web search, final data only, at most `rowLimit` rows. */
export async function queryGoogleSearchConsole(
  options: GoogleAnalyticsCallOptions & {
    readonly accessToken: string;
    readonly siteUrl: string;
    readonly startDate: string;
    readonly endDate: string;
    readonly dimensions: readonly GoogleSearchConsoleDimension[];
    readonly rowLimit: number;
  },
): Promise<GoogleSearchConsoleReportResult> {
  if (!DATE.test(options.startDate) || !DATE.test(options.endDate) || options.startDate > options.endDate) return { ok: false, failure: 'REJECTED' };
  if (!Number.isInteger(options.rowLimit) || options.rowLimit < 1 || options.rowLimit > GOOGLE_SEARCH_CONSOLE_MAX_ROW_LIMIT) return { ok: false, failure: 'REJECTED' };
  if (typeof options.siteUrl !== 'string' || options.siteUrl === '' || options.siteUrl.length > 300) return { ok: false, failure: 'REJECTED' };
  const url = `${GOOGLE_SEARCH_CONSOLE_ENDPOINTS.sites}/${encodeURIComponent(options.siteUrl)}/searchAnalytics/query`;
  const result = await googleApiCall(options, url, {
    method: 'POST',
    headers: { ...bearer(options.accessToken), 'content-type': 'application/json' },
    body: JSON.stringify({
      startDate: options.startDate,
      endDate: options.endDate,
      dimensions: [...options.dimensions],
      type: 'web',
      dataState: 'final',
      rowLimit: options.rowLimit,
      startRow: 0,
    }),
  });
  if (typeof result === 'string') return { ok: false, failure: result };
  if (result.status !== 200) return { ok: false, failure: googleAnalyticsErrorClass(result.status, result.payload) };
  const report = parseGoogleSearchConsoleReport(result.payload, options.dimensions, options.rowLimit);
  return report ? { ok: true, report } : { ok: false, failure: 'MALFORMED' };
}
