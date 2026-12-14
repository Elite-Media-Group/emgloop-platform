// The organization's GA4 connection lifecycle, against an in-memory repository and a fake Google port.
// Proves: authority (view vs update), session-bound single-use state with PKCE, the exact-scope gate (and
// that a refused grant is never revoked), org-bound sealing, read failures, account restriction, and that the
// Workspace connection skips a Google revoke for a known GA4 holder. NO VALUE IS A REAL CREDENTIAL.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { GoogleTokenResult } from '@emgloop/providers';
import { GOOGLE_ANALYTICS_SCOPE } from '@emgloop/shared';

import { GoogleAnalyticsService, googleAnalyticsDateInZone, googleAnalyticsPkceChallenge, googleAnalyticsPkceVerifier, type GoogleAnalyticsPort } from '../src/services/google/google-analytics.service';
import { OrganizationCredentialSealer } from '../src/services/connections/organization-credential-sealer';
import { googleAnalyticsGrantHeld, type GoogleAnalyticsRepository } from '../src/repositories/google-analytics.repository';
import type { SealedOrganizationCredential } from '../src/services/connections/organization-credential-sealer';

const sha = (v: string) => createHash('sha256').update(v, 'utf8').digest('hex');
const KEY = randomBytes(32);
const CLIENT = '123456789012-abcdef.apps.googleusercontent.com';
const ORG = 'org_a';
const ADMIN = { organizationId: ORG, userId: 'u_admin', name: 'Admin', sessionId: 'sess_1' };
const MANAGER = { organizationId: ORG, userId: 'u_manager', sessionId: 'sess_2' };

function memoryRepository() {
  const states: Array<{ org: string; user: string; session: string; hash: string; verifierHash: string; expires: number; consumed: boolean }> = [];
  let row: { sealed: SealedOrganizationCredential | null; scopes: string[]; failure: string | null; succeeded: Date | null; attempted: Date | null; status: string; subjectHash: string | null } | null = null;
  const repo = {
    states,
    get row() { return row; },
    async openState(org: string, user: string, a: { sessionId: string; stateHash: string; verifierHash: string; now: Date }) {
      if (states.filter((s) => s.org === org && s.user === user && !s.consumed).length >= 5) return 'TOO_MANY_ATTEMPTS' as const;
      states.push({ org, user, session: a.sessionId, hash: a.stateHash, verifierHash: a.verifierHash, expires: a.now.getTime() + 600_000, consumed: false });
      return 'OPENED' as const;
    },
    async consumeState(org: string, user: string, session: string, hash: string, now: Date) {
      const s = states.find((x) => x.org === org && x.user === user && x.session === session && x.hash === hash && !x.consumed && x.expires > now.getTime());
      if (!s) return null;
      s.consumed = true;
      return { verifierHash: s.verifierHash };
    },
    async facts(org: string) {
      if (org !== ORG || !row) return null;
      return { id: 'pc1', status: row.status, hasCredential: !!row.sealed, scopes: row.scopes, connectedAt: new Date(0), connectedByUserId: 'u_admin', revokedAt: row.sealed ? null : new Date(0), lastAttemptAt: row.attempted, lastSucceededAt: row.succeeded, lastFailureClass: row.failure, backoffUntil: null, accountId: '394139105' };
    },
    async sealedCredential(org: string) { return org === ORG && row?.sealed ? row.sealed : null; },
    async storeGrant(org: string, g: { sealed: SealedOrganizationCredential; scopes: readonly string[]; googleSubjectHash: string | null }) {
      assert.equal(org, ORG);
      row = { sealed: g.sealed, scopes: [...g.scopes], failure: null, succeeded: null, attempted: null, status: 'PENDING', subjectHash: g.googleSubjectHash };
      return { id: 'pc1' };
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
  return repo;
}

const grant = (over: Partial<{ scope: string | null; refreshToken: string | null }> = {}): GoogleTokenResult => ({
  ok: true,
  grant: { accessToken: 'ya29.fake', expiresInSeconds: 3600, refreshToken: 'refresh-fake', scope: GOOGLE_ANALYTICS_SCOPE, idToken: null, ...over },
});

function fakePort(over: Partial<GoogleAnalyticsPort> = {}) {
  const log: string[] = [];
  const port: GoogleAnalyticsPort & { log: string[]; lastVerifier?: string } = {
    log,
    authorizationUrl: ({ state, codeChallenge }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${state}&code_challenge=${codeChallenge}`,
    exchangeCode: async (_code, verifier) => { log.push('exchange'); port.lastVerifier = verifier; return grant(); },
    refresh: async () => { log.push('refresh'); return grant({ refreshToken: null }); },
    tokenInfo: async () => ({ audience: CLIENT, subject: 'google-sub-1', scope: GOOGLE_ANALYTICS_SCOPE }),
    listProperties: async (_t, accountId) => { log.push(`list:${accountId}`); return { ok: true, properties: [{ name: 'properties/42', displayName: 'Services', timeZone: 'America/New_York' }], truncated: false, outsideAccount: 0 }; },
    runSummary: async (_t, property, start, end) => { log.push(`report:${property}:${start}:${end}`); return { ok: true, summary: { metrics: { sessions: 10, totalUsers: 8, screenPageViews: 30 }, empty: false, quality: { thresholded: null, rolledUp: null, sampled: null, emptyReason: null, timeZone: 'America/New_York' } } }; },
    ...over,
  };
  return port;
}

function service(opts: { port?: GoogleAnalyticsPort; repo?: ReturnType<typeof memoryRepository>; configured?: boolean; now?: Date } = {}) {
  const repo = opts.repo ?? memoryRepository();
  const port = opts.port ?? fakePort();
  let n = 0;
  const svc = new GoogleAnalyticsService({} as PrismaClient, {
    configured: opts.configured === false ? null : { port, sealer: new OrganizationCredentialSealer(KEY), pkceKey: KEY, clientId: CLIENT, accountId: '394139105' },
    // Owner/Admin hold integrations:update; Manager holds view only (the static IAM matrix).
    authorize: async (p, action) => p.organizationId === ORG && (p.userId === 'u_admin' || (p.userId === 'u_manager' && action === 'view')),
    repository: repo as unknown as GoogleAnalyticsRepository,
    now: () => opts.now ?? new Date('2026-12-14T18:00:00Z'),
    randomToken: () => `state-token-${String(++n).padStart(8, '0')}`,
  });
  return { svc, repo, port };
}

async function begin(svc: GoogleAnalyticsService) {
  const r = await svc.beginConnect(ADMIN);
  assert.equal(r.kind, 'redirect');
  return new URL((r as { url: string }).url).searchParams;
}

describe('authority and configuration', () => {
  it('only integrations:update may connect or disconnect; view may read status', async () => {
    const { svc } = service();
    assert.deepEqual(await svc.beginConnect(MANAGER), { kind: 'return', outcome: 'NOT_PERMITTED' });
    assert.equal(await svc.disconnect(MANAGER), 'NOT_PERMITTED');
    const status = await svc.status(MANAGER);
    assert.ok(status.permitted && status.canManage === false);
    assert.deepEqual(await svc.status({ organizationId: 'org_b', userId: 'u_admin' }), { permitted: false });
  });

  it('an unconfigured deployment refuses before storing anything', async () => {
    const { svc, repo } = service({ configured: false });
    assert.deepEqual(await svc.beginConnect(ADMIN), { kind: 'return', outcome: 'NOT_CONFIGURED' });
    assert.equal(repo.states.length, 0);
    assert.deepEqual(await svc.properties(ADMIN), { ok: false, failure: 'NOT_CONFIGURED' });
  });
});

describe('state and PKCE', () => {
  it('records only hashes; the challenge is S256 of an HMAC-derived verifier sent at exchange', async () => {
    const { svc, repo, port } = service();
    const q = await begin(svc);
    const state = q.get('state')!;
    const verifier = googleAnalyticsPkceVerifier(KEY, state);
    assert.equal(q.get('code_challenge'), googleAnalyticsPkceChallenge(verifier));
    assert.equal(repo.states[0]!.hash, sha(state));
    assert.equal(repo.states[0]!.verifierHash, sha(verifier));
    assert.ok(!JSON.stringify(repo.states).includes(state));
    assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), 'CONNECTED');
    assert.equal((port as { lastVerifier?: string }).lastVerifier, verifier);
  });

  it('is single-use and bound to the same organization, person and session', async () => {
    const { svc, port } = service();
    const state = (await begin(svc)).get('state')!;
    assert.equal(await svc.completeConnect({ ...ADMIN, sessionId: 'other' }, { state, code: 'code-12345678' }), 'STATE_INVALID');
    assert.equal(await svc.completeConnect({ ...ADMIN, organizationId: 'org_b' }, { state, code: 'code-12345678' }), 'STATE_INVALID');
    assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), 'CONNECTED');
    assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), 'STATE_INVALID');
    assert.equal(await svc.completeConnect(null, { state, code: 'code-12345678' }), 'STATE_INVALID');
    assert.equal(port.log.filter((l) => l === 'exchange').length, 1);
  });

  it('an expired attempt and a declined consent store nothing', async () => {
    const repo = memoryRepository();
    const first = service({ repo });
    const state = (await begin(first.svc)).get('state')!;
    const later = service({ repo, now: new Date('2026-12-14T18:11:00Z') });
    assert.equal(await later.svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), 'STATE_INVALID');
    const d = service();
    const s2 = (await begin(d.svc)).get('state')!;
    assert.equal(await d.svc.completeConnect(ADMIN, { state: s2, error: 'access_denied' }), 'DECLINED');
    assert.equal(d.repo.row, null);
  });
});

describe('the exact-scope gate', () => {
  for (const [label, over, outcome] of [
    ['an accumulated Workspace grant', { scope: `openid email ${GOOGLE_ANALYTICS_SCOPE} https://www.googleapis.com/auth/gmail.readonly` }, 'EXTRA_SCOPES'],
    ['no analytics scope', { scope: 'openid' }, 'GA_SCOPE_NOT_GRANTED'],
    ['no refresh token', { refreshToken: null }, 'NO_OFFLINE_ACCESS'],
  ] as const) {
    it(`refuses ${label}, stores nothing, and never revokes`, async () => {
      const port = fakePort({ exchangeCode: async () => grant(over) });
      const { svc, repo } = service({ port });
      const state = (await begin(svc)).get('state')!;
      assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), outcome);
      assert.equal(repo.row, null);
      assert.ok(!('revoke' in port), 'the GA4 port has no revoke at all');
    });
  }

  it('refuses a token tokeninfo says was issued to another client, or carries more scope', async () => {
    for (const [info, outcome] of [
      [{ audience: 'other.apps.googleusercontent.com', subject: 's', scope: GOOGLE_ANALYTICS_SCOPE }, 'WRONG_CLIENT'],
      [{ audience: CLIENT, subject: 's', scope: `${GOOGLE_ANALYTICS_SCOPE} openid` }, 'EXTRA_SCOPES'],
    ] as const) {
      const { svc, repo } = service({ port: fakePort({ tokenInfo: async () => info }) });
      const state = (await begin(svc)).get('state')!;
      assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), outcome);
      assert.equal(repo.row, null);
    }
  });
});

describe('the stored credential', () => {
  it('is sealed to this organization, records a hashed Google subject and the exact scope, and a first read', async () => {
    const { svc, repo } = service();
    const state = (await begin(svc)).get('state')!;
    assert.equal(await svc.completeConnect(ADMIN, { state, code: 'code-12345678' }), 'CONNECTED');
    const row = repo.row!;
    assert.deepEqual(row.scopes, [GOOGLE_ANALYTICS_SCOPE]);
    assert.equal(row.subjectHash, sha('google-sub-1'));
    assert.equal(row.status, 'CONNECTED');
    assert.ok(!Buffer.from(row.sealed!.sealed).toString('utf8').includes('refresh-fake'));
    const sealer = new OrganizationCredentialSealer(KEY);
    assert.equal(sealer.open({ organizationId: ORG, provider: 'ga4', credentialKind: 'OAUTH_REFRESH_TOKEN' }, row.sealed!), 'refresh-fake');
    assert.throws(() => sealer.open({ organizationId: 'org_b', provider: 'ga4', credentialKind: 'OAUTH_REFRESH_TOKEN' }, row.sealed!));
  });

  it('disconnect deletes Loop’s copy without calling Google', async () => {
    const { svc, repo, port } = service();
    const state = (await begin(svc)).get('state')!;
    await svc.completeConnect(ADMIN, { state, code: 'code-12345678' });
    const before = port.log.length;
    assert.equal(await svc.disconnect(ADMIN), 'DISCONNECTED');
    assert.equal(port.log.length, before);
    assert.equal(repo.row!.sealed, null);
    assert.equal(await svc.disconnect(ADMIN), 'NOT_CONNECTED');
  });
});

describe('reads', () => {
  async function connected(port = fakePort()) {
    const s = service({ port });
    const state = (await begin(s.svc)).get('state')!;
    await s.svc.completeConnect(ADMIN, { state, code: 'code-12345678' });
    return s;
  }

  it('lists the configured account only, and a Manager (view) may read', async () => {
    const { svc, port } = await connected();
    const r = await svc.properties(MANAGER);
    assert.ok(r.ok && r.accountId === '394139105' && r.properties.length === 1);
    assert.ok(port.log.includes('list:394139105'));
  });

  it('reports complete days ending yesterday in the property zone, only for a listed property', async () => {
    const { svc, port } = await connected();
    const r = await svc.report(ADMIN, 'properties/42', '7d');
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.report.startDate, '2026-12-07');
      assert.equal(r.report.endDate, '2026-12-13');
      assert.equal(r.report.summary.metrics.sessions, 10);
    }
    assert.ok(port.log.includes('report:properties/42:2026-12-07:2026-12-13'));
    assert.deepEqual(await svc.report(ADMIN, 'properties/999', '7d'), { ok: false, failure: 'PROPERTY_NOT_IN_ACCOUNT' });
    assert.ok(!port.log.some((l) => l.startsWith('report:properties/999')));
  });

  it('classifies a refused refresh, a lost scope, an unopenable key and a Google failure, recording health', async () => {
    const refused = await connected(fakePort({ refresh: async () => ({ ok: false, failure: 'INVALID_GRANT' }) }));
    assert.deepEqual(await refused.svc.properties(ADMIN), { ok: false, failure: 'REFRESH_REFUSED' });
    assert.equal(refused.repo.row!.failure, 'REFRESH_REFUSED');

    const narrowed = await connected(fakePort({ refresh: async () => grant({ scope: 'openid', refreshToken: null }) }));
    assert.deepEqual(await narrowed.svc.properties(ADMIN), { ok: false, failure: 'SCOPE_MISSING' });

    const denied = await connected();
    denied.port.listProperties = async () => ({ ok: false, failure: 'PERMISSION_DENIED' });
    assert.deepEqual(await denied.svc.properties(ADMIN), { ok: false, failure: 'PERMISSION_DENIED' });
    const status = await denied.svc.status(ADMIN);
    assert.ok(status.permitted && status.state === 'FAILING');

    const rotated = await connected();
    const other = new GoogleAnalyticsService({} as PrismaClient, {
      configured: { port: rotated.port, sealer: new OrganizationCredentialSealer(randomBytes(32)), pkceKey: KEY, clientId: CLIENT, accountId: '394139105' },
      authorize: async () => true,
      repository: rotated.repo as unknown as GoogleAnalyticsRepository,
    });
    assert.deepEqual(await other.properties(ADMIN), { ok: false, failure: 'CREDENTIAL_UNOPENABLE' });
  });

  it('computes calendar dates in the property zone', () => {
    const now = new Date('2026-12-14T03:00:00Z'); // still Dec 13 in New York
    assert.equal(googleAnalyticsDateInZone(now, 'America/New_York', 1), '2026-12-12');
    assert.equal(googleAnalyticsDateInZone(now, 'UTC', 1), '2026-12-13');
    assert.equal(googleAnalyticsDateInZone(now, 'Not/AZone', 1), '2026-12-13');
  });
});

describe('the Workspace revoke protection', () => {
  function prismaWith(rows: Array<{ organizationId: string; connectedByUserId: string; metadata: Record<string, unknown> }>) {
    return {
      providerConnection: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          const m = where.metadata as { path?: string[]; equals?: string } | undefined;
          const hit = rows.find((r) =>
            m ? r.metadata[m.path![0]!] === m.equals : r.organizationId === where.organizationId && r.connectedByUserId === where.connectedByUserId,
          );
          return hit ? { id: 'pc', metadata: hit.metadata } : null;
        },
      },
    } as unknown as PrismaClient;
  }

  it('is held for the same Google account by hashed subject, or by the same person when no subject was recorded', async () => {
    const bySubject = prismaWith([{ organizationId: ORG, connectedByUserId: 'u_admin', metadata: { googleSubjectHash: sha('sub-1') } }]);
    assert.equal(await googleAnalyticsGrantHeld(bySubject, { organizationId: 'org_x', userId: 'u_other', googleSubjectHash: sha('sub-1') }), true);
    assert.equal(await googleAnalyticsGrantHeld(bySubject, { organizationId: ORG, userId: 'u_admin', googleSubjectHash: sha('sub-2') }), false, 'a different Google account of the same person is revoked normally');
    const noSubject = prismaWith([{ organizationId: ORG, connectedByUserId: 'u_admin', metadata: {} }]);
    assert.equal(await googleAnalyticsGrantHeld(noSubject, { organizationId: ORG, userId: 'u_admin', googleSubjectHash: sha('sub-2') }), true);
    assert.equal(await googleAnalyticsGrantHeld(noSubject, { organizationId: ORG, userId: 'u_else', googleSubjectHash: sha('sub-2') }), false);
    assert.equal(await googleAnalyticsGrantHeld({} as PrismaClient, { organizationId: ORG, userId: 'u', googleSubjectHash: 'h' }), false);
  });
});
