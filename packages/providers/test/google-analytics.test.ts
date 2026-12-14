// The GA4 adapter: consent URL, PKCE exchange, tokeninfo, paginated account-restricted property listing,
// report parsing and failure classification. A fake fetch records every request; no network is used.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  exchangeGoogleAuthorizationCode,
  googleAnalyticsAuthorizationUrl,
  googleAnalyticsErrorClass,
  listGoogleAnalyticsProperties,
  parseGoogleAnalyticsSummary,
  readGoogleTokenInfo,
  runGoogleAnalyticsSummary,
} from '../src';

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
function fakeFetch(answers: Array<{ status: number; body: unknown } | Error>) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    const next = answers.shift();
    if (!next) throw new Error('unexpected call');
    if (next instanceof Error) throw next;
    return { status: next.status, json: async () => next.body };
  };
  return { calls, fetchImpl };
}

const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';

describe('consent and token exchange', () => {
  it('asks for analytics.readonly only, offline, PKCE S256, without accumulating earlier grants', () => {
    const url = new URL(googleAnalyticsAuthorizationUrl({ clientId: 'c.apps.googleusercontent.com', redirectUri: 'https://app.emgloop.com/api/integrations/google-analytics/callback', scope: SCOPE, state: 's', codeChallenge: 'ch' }));
    const p = url.searchParams;
    assert.equal(p.get('scope'), SCOPE);
    assert.equal(p.get('access_type'), 'offline');
    assert.equal(p.get('include_granted_scopes'), 'false');
    assert.equal(p.get('prompt'), 'consent');
    assert.equal(p.get('code_challenge'), 'ch');
    assert.equal(p.get('code_challenge_method'), 'S256');
    assert.equal(p.get('redirect_uri'), 'https://app.emgloop.com/api/integrations/google-analytics/callback');
  });

  it('sends the PKCE verifier with the code, and only when given', async () => {
    const { calls, fetchImpl } = fakeFetch([{ status: 200, body: { access_token: 'a', expires_in: 10 } }, { status: 200, body: { access_token: 'a', expires_in: 10 } }]);
    await exchangeGoogleAuthorizationCode({ fetchImpl, client: { clientId: 'c', clientSecret: 's' }, redirectUri: 'r', code: 'code', codeVerifier: 'v'.repeat(43) });
    await exchangeGoogleAuthorizationCode({ fetchImpl, client: { clientId: 'c', clientSecret: 's' }, redirectUri: 'r', code: 'code' });
    assert.equal(new URLSearchParams(calls[0]!.body).get('code_verifier'), 'v'.repeat(43));
    assert.equal(new URLSearchParams(calls[1]!.body).get('code_verifier'), null);
  });

  it('tokeninfo is POSTed (token never in a URL) and fails to null', async () => {
    const { calls, fetchImpl } = fakeFetch([{ status: 200, body: { aud: 'c', sub: '42', scope: SCOPE } }, { status: 400, body: { error: 'invalid_token' } }]);
    assert.deepEqual(await readGoogleTokenInfo({ fetchImpl, accessToken: 'ya29-secret-token' }), { audience: 'c', subject: '42', scope: SCOPE });
    assert.equal(calls[0]!.method, 'POST');
    assert.doesNotMatch(calls[0]!.url, /ya29-secret-token/);
    assert.equal(new URLSearchParams(calls[0]!.body).get('access_token'), 'ya29-secret-token');
    assert.equal(await readGoogleTokenInfo({ fetchImpl, accessToken: 'ya29-secret-token' }), null);
  });
});

describe('property discovery', () => {
  const prop = (id: string, parent = 'accounts/394139105', displayName = `Site ${id}`) => ({ name: `properties/${id}`, parent, displayName, timeZone: 'America/New_York' });

  it('reads every page, filtered to the one account, and drops any row from another account', async () => {
    const { calls, fetchImpl } = fakeFetch([
      { status: 200, body: { properties: [prop('2', undefined, 'B'), prop('9', 'accounts/1')], nextPageToken: 'p2' } },
      { status: 200, body: { properties: [prop('1', undefined, 'A')] } },
    ]);
    const r = await listGoogleAnalyticsProperties({ fetchImpl, accessToken: 'tok', accountId: '394139105' });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.deepEqual(r.properties.map((p) => p.name), ['properties/1', 'properties/2']);
    assert.equal(r.outsideAccount, 1);
    assert.equal(r.truncated, false);
    assert.equal(calls.length, 2);
    for (const c of calls) {
      assert.equal(c.method, 'GET');
      assert.equal(new URL(c.url).searchParams.get('filter'), 'parent:accounts/394139105');
      assert.equal(c.headers.authorization, 'Bearer tok');
    }
    assert.equal(new URL(calls[1]!.url).searchParams.get('pageToken'), 'p2');
  });

  it('is bounded, refuses a looping page token, and classifies failures', async () => {
    const loop = fakeFetch([{ status: 200, body: { properties: [], nextPageToken: 'same' } }, { status: 200, body: { properties: [], nextPageToken: 'same' } }]);
    assert.deepEqual(await listGoogleAnalyticsProperties({ fetchImpl: loop.fetchImpl, accessToken: 't', accountId: '1' }), { ok: false, failure: 'MALFORMED' });
    const bounded = fakeFetch([{ status: 200, body: { nextPageToken: 'a' } }, { status: 200, body: { nextPageToken: 'b' } }]);
    const r = await listGoogleAnalyticsProperties({ fetchImpl: bounded.fetchImpl, accessToken: 't', accountId: '1', maxPages: 2 });
    assert.ok(r.ok && r.truncated);
    const denied = fakeFetch([{ status: 403, body: { error: { status: 'PERMISSION_DENIED', message: 'secret text' } } }]);
    assert.deepEqual(await listGoogleAnalyticsProperties({ fetchImpl: denied.fetchImpl, accessToken: 't', accountId: '1' }), { ok: false, failure: 'PERMISSION_DENIED' });
    const down = fakeFetch([new Error('boom')]);
    assert.deepEqual(await listGoogleAnalyticsProperties({ fetchImpl: down.fetchImpl, accessToken: 't', accountId: '1' }), { ok: false, failure: 'NETWORK' });
    assert.deepEqual(await listGoogleAnalyticsProperties({ fetchImpl: down.fetchImpl, accessToken: 't', accountId: 'accounts/1' }), { ok: false, failure: 'REJECTED' });
    const malformed = fakeFetch([{ status: 200, body: { properties: [{ name: 'properties/x' }] } }]);
    assert.deepEqual(await listGoogleAnalyticsProperties({ fetchImpl: malformed.fetchImpl, accessToken: 't', accountId: '1' }), { ok: false, failure: 'MALFORMED' });
  });

  it('classifies Google errors by status only', () => {
    assert.equal(googleAnalyticsErrorClass(401, null), 'UNAUTHENTICATED');
    assert.equal(googleAnalyticsErrorClass(404, null), 'NOT_FOUND');
    assert.equal(googleAnalyticsErrorClass(429, null), 'QUOTA');
    assert.equal(googleAnalyticsErrorClass(403, { error: { status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] } }), 'API_DISABLED');
    assert.equal(googleAnalyticsErrorClass(500, null), 'REJECTED');
  });
});

describe('the report', () => {
  const headers = [{ name: 'sessions', type: 'TYPE_INTEGER' }, { name: 'totalUsers', type: 'TYPE_INTEGER' }, { name: 'screenPageViews', type: 'TYPE_INTEGER' }];

  it('reads the three metrics and Google’s quality flags', () => {
    const s = parseGoogleAnalyticsSummary({
      metricHeaders: headers,
      rows: [{ metricValues: [{ value: '120' }, { value: '95' }, { value: '310' }] }],
      metadata: { timeZone: 'America/New_York', subjectToThresholding: true, dataLossFromOtherRow: false },
    });
    assert.deepEqual(s?.metrics, { sessions: 120, totalUsers: 95, screenPageViews: 310 });
    assert.equal(s?.empty, false);
    assert.equal(s?.quality.thresholded, true);
    assert.equal(s?.quality.timeZone, 'America/New_York');
  });

  it('no row is empty with null metrics, never zero; a bad value is null; a wrong shape is malformed', () => {
    const empty = parseGoogleAnalyticsSummary({ metricHeaders: headers, metadata: {} });
    assert.deepEqual(empty?.metrics, { sessions: null, totalUsers: null, screenPageViews: null });
    assert.equal(empty?.empty, true);
    const bad = parseGoogleAnalyticsSummary({ metricHeaders: headers, rows: [{ metricValues: [{ value: '-1' }, { value: 'NaN' }, { value: '7' }] }] });
    assert.deepEqual(bad?.metrics, { sessions: null, totalUsers: null, screenPageViews: 7 });
    assert.equal(parseGoogleAnalyticsSummary({ metricHeaders: headers, rows: [{ metricValues: [{ value: '1' }] }] }), null);
    assert.equal(parseGoogleAnalyticsSummary({ metricHeaders: headers, rows: [{}, {}] }), null);
    assert.equal(parseGoogleAnalyticsSummary('nope'), null);
  });

  it('POSTs one read-only runReport for the property and dates, and refuses bad input before calling', async () => {
    const { calls, fetchImpl } = fakeFetch([{ status: 200, body: { metricHeaders: headers, rows: [{ metricValues: [{ value: '1' }, { value: '1' }, { value: '2' }] }] } }]);
    const r = await runGoogleAnalyticsSummary({ fetchImpl, accessToken: 't', property: 'properties/42', startDate: '2026-11-16', endDate: '2026-12-13' });
    assert.ok(r.ok);
    assert.equal(calls[0]!.url, 'https://analyticsdata.googleapis.com/v1beta/properties/42:runReport');
    assert.deepEqual(JSON.parse(calls[0]!.body!), {
      dateRanges: [{ startDate: '2026-11-16', endDate: '2026-12-13' }],
      metrics: [{ name: 'sessions' }, { name: 'totalUsers' }, { name: 'screenPageViews' }],
    });
    assert.deepEqual(await runGoogleAnalyticsSummary({ fetchImpl, accessToken: 't', property: 'properties/42/x', startDate: '2026-11-16', endDate: '2026-12-13' }), { ok: false, failure: 'REJECTED' });
  });
});
