// Google Analytics 4: the read-only adapter. Every call is a READ; nothing here writes to Google.
//
//   - the authorization URL: `analytics.readonly` ONLY, offline, PKCE (S256), and NO incremental
//     accumulation (`include_granted_scopes=false`), so a Workspace grant is never folded in;
//   - tokeninfo, to confirm the token's audience and scope and learn the Google account's `sub`;
//   - the Admin API property list, every page, restricted to ONE account (filter AND a per-row check);
//   - the Data API, one aggregate report: sessions, totalUsers and screenPageViews for a date range.
//
// Parsing is strict and honest: a metric Google did not report is NULL, never 0, and a body that is not
// what Google documents is MALFORMED. No token, no response text and no error message leaves this file;
// failures are codes. The fetch is injected -- the caller hardens it (no-store, redirect: 'error').

import { GOOGLE_OAUTH_ENDPOINTS, GOOGLE_OAUTH_TIMEOUT_MS } from '../google-workspace/oauth';

export const GOOGLE_ANALYTICS_ENDPOINTS = Object.freeze({
  tokenInfo: 'https://oauth2.googleapis.com/tokeninfo',
  adminProperties: 'https://analyticsadmin.googleapis.com/v1beta/properties',
  dataApi: 'https://analyticsdata.googleapis.com/v1beta',
});

/** The Admin API's own maximum page size. */
export const GOOGLE_ANALYTICS_PROPERTY_PAGE_SIZE = 200;
/** A bound on pages read per listing: 20 x 200 properties. Beyond it the list is reported truncated. */
export const GOOGLE_ANALYTICS_MAX_PROPERTY_PAGES = 20;

/** The three metrics this connection reads, in the order requested. */
export const GOOGLE_ANALYTICS_SUMMARY_METRICS = Object.freeze(['sessions', 'totalUsers', 'screenPageViews'] as const);
export type GoogleAnalyticsSummaryMetric = (typeof GOOGLE_ANALYTICS_SUMMARY_METRICS)[number];

type FetchLike = (
  input: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

export interface GoogleAnalyticsCallOptions {
  readonly fetchImpl: FetchLike;
  readonly timeoutMs?: number;
}

/**
 *   UNAUTHENTICATED  Google refused the access token (401).
 *   PERMISSION_DENIED the Google account cannot read this account/property (403).
 *   NOT_FOUND        the property does not exist (404).
 *   QUOTA            the property's or project's quota is exhausted (429).
 *   API_DISABLED     the Analytics Admin/Data API is not enabled on the Google Cloud project.
 *   REJECTED         any other error response.
 *   MALFORMED        a success status with a body that is not what Google documents.
 *   NETWORK/TIMEOUT  no response (in time).
 */
export type GoogleAnalyticsFailure = 'UNAUTHENTICATED' | 'PERMISSION_DENIED' | 'NOT_FOUND' | 'QUOTA' | 'API_DISABLED' | 'REJECTED' | 'MALFORMED' | 'NETWORK' | 'TIMEOUT';

export interface GoogleAnalyticsAuthorizationRequest {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly scope: string;
  readonly state: string;
  readonly codeChallenge: string;
}

/** The consent URL: one scope, offline, PKCE S256, consent shown, no accumulation of earlier grants. */
export function googleAnalyticsAuthorizationUrl(request: GoogleAnalyticsAuthorizationRequest): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: request.clientId,
    redirect_uri: request.redirectUri,
    scope: request.scope,
    access_type: 'offline',
    include_granted_scopes: 'false',
    prompt: 'consent',
    state: request.state,
    code_challenge: request.codeChallenge,
    code_challenge_method: 'S256',
  });
  return `${GOOGLE_OAUTH_ENDPOINTS.authorize}?${params.toString()}`;
}

/** One bounded call to a Google API: aborted at the timeout, the body parsed once, never thrown. */
export async function googleApiCall(
  options: GoogleAnalyticsCallOptions,
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
): Promise<{ status: number; payload: unknown } | 'NETWORK' | 'TIMEOUT'> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? GOOGLE_OAUTH_TIMEOUT_MS);
  try {
    const response = await options.fetchImpl(url, { ...init, signal: controller.signal });
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    return { status: response.status, payload };
  } catch {
    return controller.signal.aborted ? 'TIMEOUT' : 'NETWORK';
  } finally {
    clearTimeout(timer);
  }
}

/** Classify a Google API error response. Reads only Google's status codes, never its message. */
export function googleAnalyticsErrorClass(status: number, payload: unknown): GoogleAnalyticsFailure {
  const error = payload && typeof payload === 'object' ? (payload as { error?: unknown }).error : undefined;
  const e = error && typeof error === 'object' ? (error as { status?: unknown; details?: unknown }) : null;
  const details = Array.isArray(e?.details) ? (e!.details as unknown[]) : [];
  const disabled = details.some(
    (d) => d && typeof d === 'object' && ((d as { reason?: unknown }).reason === 'SERVICE_DISABLED' || (d as { reason?: unknown }).reason === 'ACCESS_NOT_CONFIGURED'),
  );
  if (disabled) return 'API_DISABLED';
  if (status === 401 || e?.status === 'UNAUTHENTICATED') return 'UNAUTHENTICATED';
  if (status === 403 || e?.status === 'PERMISSION_DENIED') return 'PERMISSION_DENIED';
  if (status === 404 || e?.status === 'NOT_FOUND') return 'NOT_FOUND';
  if (status === 429 || e?.status === 'RESOURCE_EXHAUSTED') return 'QUOTA';
  return 'REJECTED';
}

const bearer = (accessToken: string) => ({ authorization: `Bearer ${accessToken}`, accept: 'application/json' });

// --- tokeninfo -------------------------------------------------------------------------------------------

export interface GoogleTokenInfo {
  /** The OAuth client the token was issued to. */
  readonly audience: string | null;
  /** The Google account's stable id. */
  readonly subject: string | null;
  readonly scope: string | null;
}

/** What Google says about an access token. POSTed, so the token is never in a URL. Null on any failure. */
export async function readGoogleTokenInfo(options: GoogleAnalyticsCallOptions & { readonly accessToken: string }): Promise<GoogleTokenInfo | null> {
  const result = await googleApiCall(options, GOOGLE_ANALYTICS_ENDPOINTS.tokenInfo, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ access_token: options.accessToken }).toString(),
  });
  if (typeof result === 'string' || result.status !== 200 || !result.payload || typeof result.payload !== 'object') return null;
  const p = result.payload as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
  return { audience: str(p.aud) ?? str(p.azp), subject: str(p.sub), scope: str(p.scope) };
}

// --- Admin API: properties --------------------------------------------------------------------------------

export interface GoogleAnalyticsProperty {
  /** `properties/<digits>`. */
  readonly name: string;
  readonly displayName: string;
  /** The IANA zone the property's reporting days are in, when Google said. */
  readonly timeZone: string | null;
}

export interface GoogleAnalyticsPropertyPage {
  readonly properties: readonly GoogleAnalyticsProperty[];
  readonly nextPageToken: string | null;
  /** Rows Google returned that were not in the requested account, dropped. */
  readonly outsideAccount: number;
}

const PROPERTY_NAME = /^properties\/[0-9]{1,20}$/;
const ZONE = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+){0,2}$|^UTC$/;

/** One page of `properties.list`, keeping only properties whose parent is exactly `accounts/<accountId>`. */
export function parseGoogleAnalyticsPropertyPage(payload: unknown, accountId: string): GoogleAnalyticsPropertyPage | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as { properties?: unknown; nextPageToken?: unknown };
  if (p.properties !== undefined && !Array.isArray(p.properties)) return null;
  const parent = `accounts/${accountId}`;
  const properties: GoogleAnalyticsProperty[] = [];
  let outsideAccount = 0;
  for (const raw of (p.properties as unknown[] | undefined) ?? []) {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.name !== 'string' || !PROPERTY_NAME.test(r.name)) return null;
    if (r.parent !== parent) {
      outsideAccount += 1;
      continue;
    }
    const displayName = typeof r.displayName === 'string' && r.displayName.trim() !== '' ? r.displayName.trim().slice(0, 200) : r.name;
    const timeZone = typeof r.timeZone === 'string' && ZONE.test(r.timeZone) ? r.timeZone : null;
    properties.push({ name: r.name, displayName, timeZone });
  }
  const token = typeof p.nextPageToken === 'string' && p.nextPageToken !== '' ? p.nextPageToken : null;
  return { properties, nextPageToken: token, outsideAccount };
}

export type GoogleAnalyticsPropertyListResult =
  | { readonly ok: true; readonly properties: readonly GoogleAnalyticsProperty[]; readonly truncated: boolean; readonly outsideAccount: number }
  | { readonly ok: false; readonly failure: GoogleAnalyticsFailure };

/** Every property of one account, page by page, bounded. Sorted by display name. */
export async function listGoogleAnalyticsProperties(
  options: GoogleAnalyticsCallOptions & { readonly accessToken: string; readonly accountId: string; readonly maxPages?: number },
): Promise<GoogleAnalyticsPropertyListResult> {
  if (!/^[0-9]{1,20}$/.test(options.accountId)) return { ok: false, failure: 'REJECTED' };
  const maxPages = options.maxPages ?? GOOGLE_ANALYTICS_MAX_PROPERTY_PAGES;
  const seen = new Map<string, GoogleAnalyticsProperty>();
  let outsideAccount = 0;
  let pageToken: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({ filter: `parent:accounts/${options.accountId}`, pageSize: String(GOOGLE_ANALYTICS_PROPERTY_PAGE_SIZE) });
    if (pageToken) params.set('pageToken', pageToken);
    const result = await googleApiCall(options, `${GOOGLE_ANALYTICS_ENDPOINTS.adminProperties}?${params.toString()}`, { method: 'GET', headers: bearer(options.accessToken) });
    if (typeof result === 'string') return { ok: false, failure: result };
    if (result.status !== 200) return { ok: false, failure: googleAnalyticsErrorClass(result.status, result.payload) };
    const parsed = parseGoogleAnalyticsPropertyPage(result.payload, options.accountId);
    if (!parsed) return { ok: false, failure: 'MALFORMED' };
    for (const property of parsed.properties) seen.set(property.name, property);
    outsideAccount += parsed.outsideAccount;
    if (!parsed.nextPageToken) {
      return { ok: true, properties: [...seen.values()].sort((a, b) => a.displayName.localeCompare(b.displayName)), truncated: false, outsideAccount };
    }
    if (parsed.nextPageToken === pageToken) return { ok: false, failure: 'MALFORMED' };
    pageToken = parsed.nextPageToken;
  }
  return { ok: true, properties: [...seen.values()].sort((a, b) => a.displayName.localeCompare(b.displayName)), truncated: true, outsideAccount };
}

// --- Data API: one aggregate report ------------------------------------------------------------------------

export interface GoogleAnalyticsSummary {
  /** NULL means Google did not report the metric -- never a fabricated 0. */
  readonly metrics: Readonly<Record<GoogleAnalyticsSummaryMetric, number | null>>;
  /** Google returned no row for the window (no data, or the property is new). */
  readonly empty: boolean;
  readonly quality: {
    readonly thresholded: boolean | null;
    readonly rolledUp: boolean | null;
    readonly sampled: boolean | null;
    readonly emptyReason: string | null;
    readonly timeZone: string | null;
  };
}

const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/** Parse a `runReport` response for the summary metrics, with no dimensions. Null when malformed. */
export function parseGoogleAnalyticsSummary(payload: unknown): GoogleAnalyticsSummary | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as { metricHeaders?: unknown; rows?: unknown; metadata?: unknown; dimensionHeaders?: unknown };
  if (p.metricHeaders !== undefined && !Array.isArray(p.metricHeaders)) return null;
  if (p.rows !== undefined && !Array.isArray(p.rows)) return null;
  if (Array.isArray(p.dimensionHeaders) && p.dimensionHeaders.length > 0) return null;
  const headers = ((p.metricHeaders as unknown[] | undefined) ?? []).map((h) => (h && typeof h === 'object' ? (h as { name?: unknown }).name : null));
  const rows = (p.rows as unknown[] | undefined) ?? [];
  if (rows.length > 1) return null;
  const metrics: Record<GoogleAnalyticsSummaryMetric, number | null> = { sessions: null, totalUsers: null, screenPageViews: null };
  if (rows.length === 1) {
    const row = rows[0];
    const values = row && typeof row === 'object' ? (row as { metricValues?: unknown }).metricValues : undefined;
    if (!Array.isArray(values) || values.length !== headers.length) return null;
    headers.forEach((name, i) => {
      if (typeof name !== 'string' || !(GOOGLE_ANALYTICS_SUMMARY_METRICS as readonly string[]).includes(name)) return;
      const raw = values[i] && typeof values[i] === 'object' ? (values[i] as { value?: unknown }).value : undefined;
      const n = typeof raw === 'string' && /^[0-9]+(?:\.[0-9]+)?$/.test(raw) ? Number(raw) : NaN;
      metrics[name as GoogleAnalyticsSummaryMetric] = Number.isFinite(n) && n >= 0 ? n : null;
    });
  }
  const m = p.metadata && typeof p.metadata === 'object' ? (p.metadata as Record<string, unknown>) : {};
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);
  const sampled = Array.isArray(m.samplingMetadatas) ? m.samplingMetadatas.length > 0 : null;
  const emptyReason = typeof m.emptyReason === 'string' && m.emptyReason !== '' ? m.emptyReason.slice(0, 120) : null;
  const timeZone = typeof m.timeZone === 'string' && ZONE.test(m.timeZone) ? m.timeZone : null;
  return {
    metrics,
    empty: rows.length === 0,
    quality: { thresholded: bool(m.subjectToThresholding), rolledUp: bool(m.dataLossFromOtherRow), sampled, emptyReason, timeZone },
  };
}

export type GoogleAnalyticsSummaryResult = { readonly ok: true; readonly summary: GoogleAnalyticsSummary } | { readonly ok: false; readonly failure: GoogleAnalyticsFailure };

/** Sessions, users and page views for one property over [startDate, endDate] (inclusive, property zone). */
export async function runGoogleAnalyticsSummary(
  options: GoogleAnalyticsCallOptions & { readonly accessToken: string; readonly property: string; readonly startDate: string; readonly endDate: string },
): Promise<GoogleAnalyticsSummaryResult> {
  if (!PROPERTY_NAME.test(options.property) || !DATE.test(options.startDate) || !DATE.test(options.endDate)) return { ok: false, failure: 'REJECTED' };
  const result = await googleApiCall(options, `${GOOGLE_ANALYTICS_ENDPOINTS.dataApi}/${options.property}:runReport`, {
    method: 'POST',
    headers: { ...bearer(options.accessToken), 'content-type': 'application/json' },
    body: JSON.stringify({
      dateRanges: [{ startDate: options.startDate, endDate: options.endDate }],
      metrics: GOOGLE_ANALYTICS_SUMMARY_METRICS.map((name) => ({ name })),
    }),
  });
  if (typeof result === 'string') return { ok: false, failure: result };
  if (result.status !== 200) return { ok: false, failure: googleAnalyticsErrorClass(result.status, result.payload) };
  const summary = parseGoogleAnalyticsSummary(result.payload);
  return summary ? { ok: true, summary } : { ok: false, failure: 'MALFORMED' };
}
