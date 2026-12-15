// The organization's Search Console connection, against an in-memory repository, registry and a fake Google port.
// Proves: authority (view vs update); session-bound single-use state with PKCE under the DERIVED key (never the
// GA4 one); the exact-scope gate and that a refused grant is never revoked; org-bound sealing; exact site-binding
// verification against the live Sites list (no similarity, no cross-property leak); bounded, budgeted Search
// Analytics reads; page rows outside the site and identifying queries dropped; and degraded states as codes.
// NO VALUE IS A REAL CREDENTIAL.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { GoogleSearchConsoleReportResult, GoogleTokenResult } from '@emgloop/providers';
import { GOOGLE_ANALYTICS_SCOPE, GOOGLE_SEARCH_CONSOLE_SCOPE, SEARCH_CONSOLE_LIMITS } from '@emgloop/shared';

import { GoogleSearchConsoleService, googleSearchConsoleKeys, type GoogleSearchConsolePort } from '../src/services/google/google-search-console.service';
import { googleAnalyticsPkceChallenge, googleAnalyticsPkceVerifier } from '../src/services/google/google-analytics.service';
import { OrganizationCredentialSealer, type SealedOrganizationCredential } from '../src/services/connections/organization-credential-sealer';

const sha = (v: string) => createHash('sha256').update(v, 'utf8').digest('hex');
const MATERIAL = randomBytes(32);
const KEYS = googleSearchConsoleKeys(MATERIAL);
const CLIENT = '123456789012-abcdef.apps.googleusercontent.com';
const ORG = 'org_a';
const ADMIN = { organizationId: ORG, userId: 'u_admin', name: 'Admin', sessionId: 'sess_1' };
const MANAGER = { organizationId: ORG, userId: 'u_manager', sessionId: 'sess_2' };
const NOW = new Date('2026-12-15T18:00:00Z');

const prop = (key: string, site: string | null, org = ORG) => ({ id: `wp_${key}`, organizationId: org, key, label: key, primaryDomain: `${key}.com`, lifecycle: 'LIVE', allowedDomains: [`${key}.com`], ga4PropertyId: null, searchConsoleSiteUrl: site, bingSiteUrl: null, clarityProjectId: null });
const PROPERTIES = [
  prop('consumersupporthelp', 'sc-domain:consumersupporthelp.com'),
  prop('petsinmycity', 'https://www.petsinmycity.com/'),
  prop('careinmycity', null),
  prop('foodinmycity', 'sc-domain:foodinmycity.com'),
  prop('otherorg', 'sc-domain:otherorg.com', 'org_b'),
];

function memoryRepository() {
  const states: Array<{ org: string; user: string; session: string; hash: string; verifierHash: string; expires: number; consumed: boolean }> = [];
  let row: { sealed: SealedOrganizationCredential | null; scopes: string[]; failure: string | null; succeeded: Date | null; attempted: Date | null; status: string } | null = null;
  return {
    states,
    get row() { return row; },
    async openState(org: string, user: string, a: { sessionId: string; stateHash: string; verifierHash: string; now: Date }) {
      states.push({ org, user, session: a.sessionId, hash: a.stateHash, verifierHash: a.verifierHash, expires: a.now.getTime() + 600_000, consumed: false });
      return 'OPENED' as const;
    },
    async consumeState(org: string, user: string, session: string, hash: string, now: Date) {
      const s = states.find((x) => x.org === org && x.user === user && x.session === session && x.hash === hash && !x.consumed && x.expires > now.getTime());
      if (!s) return null;
      s.consumed = true;
      return { verifierHash: s.verifierHash };
    },
    async grantFacts(org: string) {
      if (org !== ORG || !row) return null;
      return { id: 'pc2', status: row.status, hasCredential: !!row.sealed, scopes: row.scopes, connectedAt: NOW, connectedByUserId: 'u_admin', revokedAt: row.sealed ? null : NOW, lastAttemptAt: row.attempted, lastSucceededAt: row.succeeded, lastFailureClass: row.failure, backoffUntil: null, metadata: {} };
    },
    async sealedCredential(org: string) { return org === ORG && row?.sealed ? row.sealed : null; },
    async storeOrganizationGrant(org: string, g: { sealed: SealedOrganizationCredential; scopes: readonly string[] }) {
      assert.equal(org, ORG);
      row = { sealed: g.sealed, scopes: [...g.scopes], failure: null, succeeded: null, attempted: null, status: 'PENDING' };
      return { id: 'pc2' };
    },
    async recordAttempt(org: string, a: { succeeded: boolean; at: Date; failureClass?: string }) {
      if (org !== ORG || !row?.sealed) return false;
      row.attempted = a.at;
      if (a.succeeded) { row.succeeded = a.at; row.failure = null; row.status = 'CONNECTED'; } else row.failure = a.failureClass!;
      return true;
    },
    async removeCredential(org: string) {
      if (org !== ORG || !row?.sealed) return false;
      row.sealed = null; row.status = 'DISCONNECTED';
      return true;
    },
  };
}

const grant = (over: Partial<{ scope: string | null; refreshToken: string | null }> = {}): GoogleTokenResult => ({
  ok: true,
  grant: { accessToken: 'ya29.fake', expiresInSeconds: 3600, refreshToken: 'refresh-fake', scope: GOOGLE_SEARCH_CONSOLE_SCOPE, idToken: null, ...over },
});

const SITES = [
  { siteUrl: 'sc-domain:consumersupporthelp.com', permissionLevel: 'siteFullUser' },
  // A URL-prefix site for the SAME host as a registered domain property does not satisfy it, and vice versa.
  { siteUrl: 'https://petsinmycity.com/', permissionLevel: 'siteOwner' },
  { siteUrl: 'sc-domain:foodinmycity.com', permissionLevel: 'siteUnverifiedUser' },
  { siteUrl: 'sc-domain:otherorg.com', permissionLevel: 'siteOwner' },
];

function totalsRow(clicks: number, impressions: number) {
  return { keys: [], clicks, impressions, ctr: clicks / impressions, position: 7.4321 };
}

function fakePort(over: Partial<GoogleSearchConsolePort> = {}) {
  const log: string[] = [];
  const port: GoogleSearchConsolePort & { log: string[]; lastVerifier?: string } = {
    log,
    authorizationUrl: ({ state, codeChallenge }) => `https://accounts.google.com/o/oauth2/v2/auth?scope=${encodeURIComponent(GOOGLE_SEARCH_CONSOLE_SCOPE)}&state=${state}&code_challenge=${codeChallenge}`,
    exchangeCode: async (_code, verifier) => { log.push('exchange'); port.lastVerifier = verifier; return grant(); },
    refresh: async () => { log.push('refresh'); return grant({ refreshToken: null }); },
    tokenInfo: async () => ({ audience: CLIENT, subject: 'google-sub-1', scope: GOOGLE_SEARCH_CONSOLE_SCOPE }),
    listSites: async () => { log.push('sites'); return { ok: true, sites: SITES, truncated: false }; },
    query: async (_t, r): Promise<GoogleSearchConsoleReportResult> => {
      log.push(`query:${r.siteUrl}:${r.dimensions.join(',') || 'totals'}:${r.startDate}..${r.endDate}:${r.rowLimit}`);
      if (r.dimensions.length === 0) return { ok: true, report: { rows: [totalsRow(120, 4800)], aggregation: 'byProperty' } };
      if (r.dimensions[0] === 'page') return { ok: true, report: { rows: [
        { keys: ['https://consumersupporthelp.com/contact'], clicks: 60, impressions: 1500, ctr: 0.04, position: 5.2 },
        { keys: ['https://help.consumersupporthelp.com/faq'], clicks: 20, impressions: 900, ctr: 0.0222, position: 9.1 },
        { keys: ['https://evil.example/consumersupporthelp.com'], clicks: 5, impressions: 50, ctr: 0.1, position: 3 },
      ], aggregation: 'byPage' } };
      return { ok: true, report: { rows: [
        { keys: ['how to contact amazon support'], clicks: 40, impressions: 1200, ctr: 0.0333, position: 4.4 },
        { keys: ['jane.doe@example.com refund'], clicks: 1, impressions: 3, ctr: 0.3333, position: 2 },
        { keys: ['call 555 123 4567'], clicks: 1, impressions: 2, ctr: 0.5, position: 1 },
      ], aggregation: 'byProperty' } };
    },
    ...over,
  };
  return port;
}

function service(opts: { port?: GoogleSearchConsolePort; repo?: ReturnType<typeof memoryRepository>; configured?: boolean; clock?: () => number } = {}) {
  const repo = opts.repo ?? memoryRepository();
  const port = opts.port ?? fakePort();
  let n = 0;
  const svc = new GoogleSearchConsoleService({} as PrismaClient, {
    configured: opts.configured === false ? null : { port, sealer: new OrganizationCredentialSealer(KEYS.sealingKey), pkceKey: KEYS.pkceKey, clientId: CLIENT },
    authorize: async (p, action) => p.organizationId === ORG && (p.userId === 'u_admin' || (p.userId === 'u_manager' && action === 'view')),
    repository: repo as never,
    registry: {
      listForOrganization: async (org) => PROPERTIES.filter((p) => p.organizationId === org) as never,
      findForOrganization: async (org, key) => (PROPERTIES.find((p) => p.organizationId === org && p.key === key) ?? null) as never,
    },
    now: () => NOW,
    clock: opts.clock,
    randomToken: () => `state-token-${String(++n).padStart(8, '0')}`,
  });
  return { svc, repo, port };
}

async function connected() {
  const s = service();
  const r = await s.svc.beginConnect(ADMIN);
  const state = new URL((r as { url: string }).url).searchParams.get('state')!;
  assert.equal(await s.svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), 'CONNECTED');
  s.port.log.length = 0;
  return s;
}

describe('keys', () => {
  it('derives Search Console keys distinct from the GA4 key material and from each other', () => {
    assert.notDeepEqual(Buffer.from(KEYS.sealingKey), MATERIAL);
    assert.notDeepEqual(Buffer.from(KEYS.pkceKey), MATERIAL);
    assert.notDeepEqual(Buffer.from(KEYS.sealingKey), Buffer.from(KEYS.pkceKey));
    assert.deepEqual(Buffer.from(googleSearchConsoleKeys(MATERIAL).sealingKey), Buffer.from(KEYS.sealingKey), 'deterministic');
    // A GA4-sealed value does not open under the Search Console key, even for the same organization.
    const ga4 = new OrganizationCredentialSealer(MATERIAL).seal({ organizationId: ORG, provider: 'google_search_console', credentialKind: 'OAUTH_REFRESH_TOKEN' }, 'x');
    assert.throws(() => new OrganizationCredentialSealer(KEYS.sealingKey).open({ organizationId: ORG, provider: 'google_search_console', credentialKind: 'OAUTH_REFRESH_TOKEN' }, ga4));
  });
});

describe('connect', () => {
  it('only integrations:update may connect or disconnect; unconfigured refuses before storing', async () => {
    const { svc, repo } = service();
    assert.deepEqual(await svc.beginConnect(MANAGER), { kind: 'return', outcome: 'NOT_PERMITTED' });
    assert.equal(await svc.disconnect(MANAGER), 'NOT_PERMITTED');
    assert.deepEqual(await svc.status({ organizationId: 'org_b', userId: 'u_admin' }), { permitted: false });
    const off = service({ configured: false });
    assert.deepEqual(await off.svc.beginConnect(ADMIN), { kind: 'return', outcome: 'NOT_CONFIGURED' });
    assert.equal(off.repo.states.length + repo.states.length, 0);
  });

  it('stores only hashes; S256 challenge of a verifier derived with the Search Console PKCE key; single-use and session-bound', async () => {
    const { svc, repo, port } = service();
    const r = await svc.beginConnect(ADMIN);
    const q = new URL((r as { url: string }).url).searchParams;
    const state = q.get('state')!;
    const verifier = googleAnalyticsPkceVerifier(KEYS.pkceKey, state);
    assert.equal(q.get('code_challenge'), googleAnalyticsPkceChallenge(verifier));
    assert.notEqual(verifier, googleAnalyticsPkceVerifier(MATERIAL, state), 'not the GA4 key');
    assert.equal(repo.states[0]!.hash, sha(state));
    assert.ok(!JSON.stringify(repo.states).includes(state));
    assert.equal(await svc.completeConnect({ ...ADMIN, sessionId: 'other' }, { state, code: 'code-12345678' }), 'STATE_INVALID');
    assert.equal(await svc.completeConnect({ ...ADMIN, organizationId: 'org_b' }, { state, code: 'code-12345678' }), 'STATE_INVALID');
    assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), 'CONNECTED');
    assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), 'STATE_INVALID');
    assert.equal(port.lastVerifier, verifier);
    assert.deepEqual(repo.row!.scopes, [GOOGLE_SEARCH_CONSOLE_SCOPE]);
    assert.ok(!JSON.stringify(repo.row).includes('refresh-fake'), 'only sealed bytes are stored');
    assert.equal(repo.row!.status, 'CONNECTED', 'first Sites read succeeded');
  });

  it('refuses a wider (accumulated) or different grant whole, stores nothing and never revokes', async () => {
    for (const [scope, expected] of [
      [`${GOOGLE_SEARCH_CONSOLE_SCOPE} ${GOOGLE_ANALYTICS_SCOPE}`, 'EXTRA_SCOPES'],
      [`${GOOGLE_SEARCH_CONSOLE_SCOPE} https://www.googleapis.com/auth/gmail.readonly`, 'EXTRA_SCOPES'],
      [GOOGLE_ANALYTICS_SCOPE, 'GSC_SCOPE_NOT_GRANTED'],
      ['https://www.googleapis.com/auth/webmasters', 'GSC_SCOPE_NOT_GRANTED'],
    ] as const) {
      const port = fakePort({ exchangeCode: async () => grant({ scope }) });
      const { svc, repo } = service({ port });
      const state = new URL(((await svc.beginConnect(ADMIN)) as { url: string }).url).searchParams.get('state')!;
      assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), expected, scope);
      assert.equal(repo.row, null);
      assert.ok(!port.log.some((l) => /revoke/i.test(l)));
    }
    const noOffline = service({ port: fakePort({ exchangeCode: async () => grant({ refreshToken: null }) }) });
    const s2 = new URL(((await noOffline.svc.beginConnect(ADMIN)) as { url: string }).url).searchParams.get('state')!;
    assert.equal(await noOffline.svc.completeConnect(ADMIN, { state: s2, code: 'code-12345678' }), 'NO_OFFLINE_ACCESS');
    const wrongClient = service({ port: fakePort({ tokenInfo: async () => ({ audience: 'other.apps.googleusercontent.com', subject: 's', scope: GOOGLE_SEARCH_CONSOLE_SCOPE }) }) });
    const s3 = new URL(((await wrongClient.svc.beginConnect(ADMIN)) as { url: string }).url).searchParams.get('state')!;
    assert.equal(await wrongClient.svc.completeConnect(ADMIN, { state: s3, code: 'code-12345678' }), 'WRONG_CLIENT');
    assert.equal(wrongClient.repo.row, null);
  });

  it('disconnect deletes Loop’s copy only', async () => {
    const { svc, repo, port } = await connected();
    assert.equal(await svc.disconnect(ADMIN), 'DISCONNECTED');
    assert.equal(repo.row!.sealed, null);
    assert.equal(await svc.disconnect(ADMIN), 'NOT_CONNECTED');
    assert.deepEqual(port.log, []);
  });
});

describe('site bindings', () => {
  it('verifies each registered site by exact match and readable permission; never lists other sites', async () => {
    const { svc } = await connected();
    const r = await svc.bindings(MANAGER);
    assert.ok(r.ok);
    const by = Object.fromEntries(r.bindings.map((b) => [b.propertyKey, b]));
    assert.deepEqual(Object.keys(by).sort(), ['careinmycity', 'consumersupporthelp', 'foodinmycity', 'petsinmycity'], 'own organization only');
    assert.equal(by.consumersupporthelp!.state, 'VERIFIED');
    assert.equal(by.consumersupporthelp!.permissionLevel, 'siteFullUser');
    assert.equal(by.petsinmycity!.state, 'SITE_NOT_IN_ACCOUNT', 'https://petsinmycity.com/ is not https://www.petsinmycity.com/');
    assert.equal(by.foodinmycity!.state, 'SITE_PERMISSION_UNVERIFIED');
    assert.equal(by.careinmycity!.state, 'NOT_BOUND');
    assert.ok(!JSON.stringify(r).includes('otherorg'), 'another organization’s site never appears');
  });

  it('reports a Sites list failure as a code, recorded as connection health', async () => {
    const s = await connected();
    s.port.listSites = async () => ({ ok: false, failure: 'API_DISABLED' });
    const r = await s.svc.bindings(ADMIN);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.failure, 'API_DISABLED');
    assert.equal(s.repo.row!.failure, 'API_DISABLED');
  });
});

describe('evidence', () => {
  it('reads only the property’s own verified site, bounded, and minimizes rows', async () => {
    const { svc, port } = await connected();
    const r = await svc.evidence(ADMIN, 'consumersupporthelp');
    assert.ok(r.ok);
    const e = r.evidence;
    const queries = port.log.filter((l) => l.startsWith('query:'));
    assert.ok(queries.every((l) => l.startsWith('query:sc-domain:consumersupporthelp.com:')));
    assert.ok(queries.length <= SEARCH_CONSOLE_LIMITS.maxRequestsPerReview);
    assert.equal(e.requests, queries.length);
    // Windows end three days before today (PT) and do not overlap.
    assert.deepEqual(e.windows.map((w) => `${w.window}:${w.startDate}..${w.endDate}`), ['28d:2026-11-15..2026-12-12', 'prior28d:2026-10-18..2026-11-14', '7d:2026-12-06..2026-12-12']);
    assert.ok(queries.every((l) => /:(1|25)$/.test(l)), 'one row for totals, top 25 for breakdowns');
    assert.deepEqual(e.pages!.rows.map((p) => p.page), ['https://consumersupporthelp.com/contact', 'https://help.consumersupporthelp.com/faq']);
    assert.equal(e.pages!.dropped, 1, 'a page outside the site is dropped');
    assert.deepEqual(e.queries!.rows.map((q) => q.query), ['how to contact amazon support']);
    assert.equal(e.queries!.dropped, 2, 'an email and a phone number never leave');
    assert.ok(!JSON.stringify(e).includes('ya29'), 'no token in evidence');
  });

  it('never reads a site that is unbound, invalid, unreadable, unverified or another organization’s', async () => {
    const { svc, port } = await connected();
    assert.deepEqual(await svc.evidence(ADMIN, 'careinmycity'), { ok: false, failure: 'NOT_BOUND' });
    assert.deepEqual(await svc.evidence(ADMIN, 'petsinmycity'), { ok: false, failure: 'SITE_NOT_IN_ACCOUNT' });
    assert.deepEqual(await svc.evidence(ADMIN, 'foodinmycity'), { ok: false, failure: 'SITE_PERMISSION_UNVERIFIED' });
    assert.deepEqual(await svc.evidence(ADMIN, 'otherorg'), { ok: false, failure: 'NOT_FOUND' });
    assert.deepEqual(await svc.evidence({ organizationId: 'org_b', userId: 'u_admin' }, 'otherorg'), { ok: false, failure: 'NOT_PERMITTED' });
    assert.ok(!port.log.some((l) => l.startsWith('query:')), 'no Search Analytics request was made');
  });

  it('degrades honestly: totals failure is a failure; a later part is recorded unread; budget stops reads', async () => {
    const quota = await connected();
    quota.port.query = async () => ({ ok: false, failure: 'QUOTA' });
    assert.deepEqual(await quota.svc.evidence(ADMIN, 'consumersupporthelp'), { ok: false, failure: 'QUOTA' });
    assert.equal(quota.repo.row!.failure, 'QUOTA');

    const partial = await connected();
    const base = partial.port.query;
    partial.port.query = async (t, r) => (r.dimensions[0] === 'query' ? { ok: false, failure: 'TIMEOUT' } : base(t, r));
    const p = await partial.svc.evidence(ADMIN, 'consumersupporthelp');
    assert.ok(p.ok && p.evidence.queries === null && p.evidence.unread.includes('queries_28d:TIMEOUT'));

    let t = 0;
    const slow = await connected();
    const s = new GoogleSearchConsoleService({} as PrismaClient, { ...(slow.svc as unknown as { deps: object }).deps, clock: () => (t += SEARCH_CONSOLE_LIMITS.reviewBudgetMs / 2) } as never);
    const b = await s.evidence(ADMIN, 'consumersupporthelp');
    assert.ok(b.ok && b.evidence.unread.some((u) => u.endsWith(':BUDGET_EXHAUSTED')));
    assert.ok(b.ok && b.evidence.requests < 5);

    const empty = await connected();
    empty.port.query = async () => ({ ok: true, report: { rows: [], aggregation: 'byProperty' } });
    const e = await empty.svc.evidence(ADMIN, 'consumersupporthelp');
    assert.ok(e.ok && e.evidence.windows.every((w) => w.totals === null), 'no rows is null, never zero');
    assert.ok(e.ok && e.evidence.pages === null && e.evidence.queries === null);

    const refused = await connected();
    refused.port.refresh = async () => ({ ok: false, failure: 'INVALID_GRANT' });
    assert.deepEqual(await refused.svc.evidence(ADMIN, 'consumersupporthelp'), { ok: false, failure: 'REFRESH_REFUSED' });
    const narrowed = await connected();
    narrowed.port.refresh = async () => grant({ refreshToken: null, scope: GOOGLE_ANALYTICS_SCOPE });
    assert.deepEqual(await narrowed.svc.evidence(ADMIN, 'consumersupporthelp'), { ok: false, failure: 'SCOPE_MISSING' });
  });
});
