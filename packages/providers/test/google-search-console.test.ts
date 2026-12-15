// The Search Console adapter: consent URL, Sites list, Search Analytics request shape and strict parsing, and
// failure classification. A fake fetch records every request; no network is used.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { googleSearchConsoleAuthorizationUrl, listGoogleSearchConsoleSites, parseGoogleSearchConsoleReport, parseGoogleSearchConsoleSites, queryGoogleSearchConsole } from '../src';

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

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

describe('consent', () => {
  it('asks for webmasters.readonly only, offline, PKCE S256, without incremental scopes', () => {
    const url = new URL(googleSearchConsoleAuthorizationUrl({ clientId: 'c.apps.googleusercontent.com', redirectUri: 'https://app.emgloop.com/api/integrations/google-search-console/callback', scope: SCOPE, state: 's'.repeat(43), codeChallenge: 'c'.repeat(43) }));
    const q = url.searchParams;
    assert.equal(q.get('scope'), SCOPE);
    assert.equal(q.get('access_type'), 'offline');
    assert.equal(q.get('include_granted_scopes'), 'false');
    assert.equal(q.get('code_challenge_method'), 'S256');
    assert.equal(q.get('prompt'), 'consent');
    assert.equal(q.get('redirect_uri'), 'https://app.emgloop.com/api/integrations/google-search-console/callback');
  });
});

describe('sites', () => {
  it('lists sites with permission levels, bounded, and refuses a malformed body', async () => {
    const f = fakeFetch([{ status: 200, body: { siteEntry: [{ siteUrl: 'sc-domain:a.com', permissionLevel: 'siteOwner' }, { siteUrl: 'https://b.com/', permissionLevel: 'siteUnverifiedUser' }] } }]);
    const r = await listGoogleSearchConsoleSites({ fetchImpl: f.fetchImpl, accessToken: 'tok', maxSites: 10 });
    assert.ok(r.ok && r.sites.length === 2 && !r.truncated);
    assert.equal(f.calls[0]!.method, 'GET');
    assert.equal(f.calls[0]!.headers.authorization, 'Bearer tok');
    assert.ok(!f.calls[0]!.url.includes('tok'), 'token never in a URL');
    assert.deepEqual(parseGoogleSearchConsoleSites({}, 10), { sites: [], truncated: false });
    assert.equal(parseGoogleSearchConsoleSites({ siteEntry: [{ siteUrl: 'x' }] }, 10), null);
    assert.equal(parseGoogleSearchConsoleSites({ siteEntry: 'x' }, 10), null);
    const many = { siteEntry: Array.from({ length: 5 }, (_, i) => ({ siteUrl: `sc-domain:s${i}.com`, permissionLevel: 'siteOwner' })) };
    assert.deepEqual(parseGoogleSearchConsoleSites(many, 3)!.truncated, true);
  });

  it('classifies failures without Google text', async () => {
    const disabled = fakeFetch([{ status: 403, body: { error: { status: 'PERMISSION_DENIED', message: 'secret text', details: [{ reason: 'SERVICE_DISABLED' }] } } }]);
    assert.deepEqual(await listGoogleSearchConsoleSites({ fetchImpl: disabled.fetchImpl, accessToken: 't', maxSites: 10 }), { ok: false, failure: 'API_DISABLED' });
    const quota = fakeFetch([{ status: 429, body: {} }]);
    assert.deepEqual(await listGoogleSearchConsoleSites({ fetchImpl: quota.fetchImpl, accessToken: 't', maxSites: 10 }), { ok: false, failure: 'QUOTA' });
    const down = fakeFetch([new Error('boom')]);
    assert.deepEqual(await listGoogleSearchConsoleSites({ fetchImpl: down.fetchImpl, accessToken: 't', maxSites: 10 }), { ok: false, failure: 'NETWORK' });
  });
});

describe('search analytics', () => {
  it('posts one bounded page of final web data for the encoded site', async () => {
    const f = fakeFetch([{ status: 200, body: { rows: [{ keys: ['https://a.com/x'], clicks: 3, impressions: 40, ctr: 0.075, position: 6.2 }], responseAggregationType: 'byPage' } }]);
    const r = await queryGoogleSearchConsole({ fetchImpl: f.fetchImpl, accessToken: 't', siteUrl: 'sc-domain:a.com', startDate: '2026-11-15', endDate: '2026-12-12', dimensions: ['page'], rowLimit: 25 });
    assert.ok(r.ok && r.report.rows.length === 1 && r.report.aggregation === 'byPage');
    assert.equal(f.calls[0]!.url, 'https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Aa.com/searchAnalytics/query');
    assert.deepEqual(JSON.parse(f.calls[0]!.body!), { startDate: '2026-11-15', endDate: '2026-12-12', dimensions: ['page'], type: 'web', dataState: 'final', rowLimit: 25, startRow: 0 });
  });

  it('refuses bad requests before any call', async () => {
    const f = fakeFetch([]);
    for (const over of [{ startDate: '2026-12-12', endDate: '2026-11-15' }, { rowLimit: 0 }, { rowLimit: 25_001 }, { startDate: 'yesterday' }, { siteUrl: '' }]) {
      const r = await queryGoogleSearchConsole({ fetchImpl: f.fetchImpl, accessToken: 't', siteUrl: 'sc-domain:a.com', startDate: '2026-11-15', endDate: '2026-12-12', dimensions: [], rowLimit: 1, ...over });
      assert.deepEqual(r, { ok: false, failure: 'REJECTED' });
    }
    assert.equal(f.calls.length, 0);
  });

  it('parses strictly: no rows is empty, wrong keys or impossible metrics are malformed', () => {
    assert.deepEqual(parseGoogleSearchConsoleReport({}, [], 1), { rows: [], aggregation: null });
    assert.equal(parseGoogleSearchConsoleReport({ rows: [{ keys: ['x'], clicks: 1, impressions: 2, ctr: 0.5, position: 1 }] }, [], 1), null);
    assert.equal(parseGoogleSearchConsoleReport({ rows: [{ keys: ['x'], clicks: 3, impressions: 2, ctr: 1, position: 1 }] }, ['query'], 5), null);
    assert.equal(parseGoogleSearchConsoleReport({ rows: [{ keys: ['x'], clicks: 1.5, impressions: 2, ctr: 0.5, position: 1 }] }, ['query'], 5), null);
    assert.equal(parseGoogleSearchConsoleReport({ rows: [{ keys: ['x'], clicks: 1, impressions: 2, ctr: 2, position: 1 }] }, ['query'], 5), null);
    assert.equal(parseGoogleSearchConsoleReport({ rows: [{ keys: ['x'], clicks: 1, impressions: 2, ctr: 0.5 }] }, ['query'], 5), null);
    assert.equal(parseGoogleSearchConsoleReport({ rows: Array.from({ length: 3 }, () => ({ keys: ['x'], clicks: 1, impressions: 2, ctr: 0.5, position: 1 })) }, ['query'], 2), null, 'more rows than asked');
  });
});
