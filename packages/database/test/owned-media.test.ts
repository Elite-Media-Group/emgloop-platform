// OwnedMediaService over fakes: GitHub (fetch), GA4, the AI gateway and the repositories. What it proves:
//   - no review without update authority, and nothing spent;
//   - a review reads only the property's own bound GA4 property, stores refs/windows but no GA4 values, sends
//     repository files as UNTRUSTED, never sends a secret-like file, and records the unbound-search gap;
//   - approval binds the exact revision/hash and refuses a moved base; opening re-checks, clears a stale approval,
//     is refused outright outside production, and only ever opens a DRAFT from a new branch;
//   - another organization's property is not found.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';

import { OwnedMediaService, ownedMediaChangeHash } from '../src/services/owned-media/owned-media.service';

const ORG = 'org_a';
const PRINCIPAL = { organizationId: ORG, userId: 'u1', name: 'Owner' };
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
const SHA = 'a'.repeat(40);
const TREE = 'b'.repeat(40);

const property = { id: 'wp1', organizationId: ORG, key: 'consumersupporthelp', label: 'Consumer Support Help', primaryDomain: 'consumersupporthelp.com', lifecycle: 'LIVE', allowedDomains: ['consumersupporthelp.com'], ga4PropertyId: '123', searchConsoleSiteUrl: null, bingSiteUrl: null };
const mapping = { id: 'm1', organizationId: ORG, webPropertyId: 'wp1', provider: 'github', owner: 'Elite-Media-Group', name: 'csh', installationId: '99', githubRepositoryId: '555', baseBranch: 'main', state: 'VERIFIED' };

function files(): Record<string, string> {
  return {
    'src/app/layout.tsx': 'export const metadata = { title: "Help" };',
    'src/app/page.tsx': 'const apiKey = "sk-' + 'ant-abcdefghijklmnopqrstuvwxyz0123";',
    'tests/seo.test.ts': 'test("x", () => {});',
  };
}

function github(opts: { head?: string } = {}) {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const content = files();
  const fetch = async (url: string, init: { method: string; body?: string }) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, url, body });
    const ok = (json: unknown) => ({ status: 200, json: async () => json });
    if (url.includes('/access_tokens')) return ok({ token: 'ghs_testtoken_' + body.permissions.contents });
    if (/\/repos\/[^/]+\/[^/]+$/.test(url)) return ok({ id: 555, name: 'csh', owner: { login: 'Elite-Media-Group' }, default_branch: 'main', archived: false });
    if (url.includes('/commits/main')) return ok({ sha: opts.head ?? SHA, commit: { tree: { sha: TREE } } });
    if (url.includes('/git/trees/') && init.method === 'GET') return ok({ tree: [...Object.keys(content), '.env', 'keys/deploy.pem'].map((path) => ({ type: 'blob', path, sha: 'c'.repeat(40), size: 10 })), truncated: false });
    const m = /\/contents\/(.+)\?ref=/.exec(url);
    if (m) {
      const path = decodeURIComponent(m[1]!);
      return path in content ? ok({ type: 'file', encoding: 'base64', content: Buffer.from(content[path]!).toString('base64') }) : { status: 404, json: async () => ({}) };
    }
    if (url.endsWith('/git/trees')) return ok({ sha: 'd'.repeat(40) });
    if (url.endsWith('/git/commits')) return ok({ sha: 'e'.repeat(40) });
    if (url.endsWith('/git/refs')) return ok({ ref: body.ref });
    if (url.endsWith('/pulls')) return ok({ number: 7, html_url: 'https://github.com/Elite-Media-Group/csh/pull/7' });
    return { status: 404, json: async () => ({}) };
  };
  return { calls, fetch };
}

function fakes(over: { canUpdate?: boolean } = {}) {
  const recorded: Record<string, unknown>[] = [];
  const approvals: unknown[] = [];
  const invalidated: string[] = [];
  const claimed: unknown[] = [];
  let proposal: Record<string, unknown> | null = null;
  const repository = {
    sourceRepositoryFor: async (org: string, id: string) => (org === ORG && id === 'wp1' ? mapping : null),
    sourceRepositories: async () => [mapping],
    latestReviews: async () => new Map(),
    reviewsFor: async () => [],
    proposalsFor: async () => [],
    repositoryHeldElsewhere: async () => [],
    recordReview: async (_org: string, data: Record<string, unknown>) => { recorded.push(data); return { id: 'rev1', ...data }; },
    proposal: async (org: string, id: string) => (org === ORG && proposal && proposal.id === id ? proposal : null),
    approveProposal: async (...args: unknown[]) => { approvals.push(args); return true; },
    invalidateApproval: async (_o: string, _i: string, reason: string) => { invalidated.push(reason); },
    claimForOpening: async (...args: unknown[]) => { claimed.push(args); return true; },
    recordOpened: async () => undefined,
  };
  const webProperties = {
    findForOrganization: async (org: string, key: string) => (org === ORG && key === property.key ? property : null),
    listForOrganization: async (org: string) => (org === ORG ? [property] : []),
  };
  const ga4Calls: string[] = [];
  const ga4Report = async (_p: unknown, name: string, window: '7d' | '28d') => {
    ga4Calls.push(`${name}:${window}`);
    return { ok: true as const, report: { property: { name, displayName: 'CSH', timeZone: 'America/New_York' }, window, startDate: '2026-11-16', endDate: '2026-12-13', timeZone: 'America/New_York', readAt: new Date(), summary: { empty: false, metrics: { sessions: 4210, totalUsers: 3100, screenPageViews: 9800 }, quality: { thresholded: false, rolledUp: false, sampled: false, emptyReason: null, timeZone: 'America/New_York' } } } };
  };
  const aiRequests: { context: { items: { sourceRef: string; trust: string; content: string }[] } }[] = [];
  return {
    recorded, approvals, invalidated, claimed, ga4Calls, aiRequests,
    setProposal: (p: Record<string, unknown>) => { proposal = p; },
    deps: (gh: ReturnType<typeof github>, externalWritesPermitted: boolean) => ({
      authorize: async (_p: unknown, action: 'view' | 'update') => action === 'view' || over.canUpdate !== false,
      ga4Report: ga4Report as never,
      github: { credentials: { appId: '1', privateKeyPem: PEM }, fetch: gh.fetch as never },
      ai: { taskActivated: true, run: async (_p: unknown, req: unknown) => { aiRequests.push(req as never); return { outcome: 'REFUSED_BY_LOOP' as const, refusals: ['BUDGET_DAILY' as never] }; } },
      externalWritesPermitted,
      repository: repository as never,
      webProperties: webProperties as never,
      now: () => new Date('2026-12-14T12:00:00Z'),
    }),
  };
}

const db = {} as never;

function approvedProposal(): Record<string, unknown> {
  const p: Record<string, unknown> = {
    id: 'prop1', organizationId: ORG, webPropertyId: 'wp1', reviewId: 'rev1', recommendationId: 'r1',
    title: 'Add a meta description', body: 'Why.',
    edits: [{ path: 'src/app/layout.tsx', find: 'title: "Help"', replace: 'title: "Help", description: "Get help"' }, { path: 'tests/meta.test.ts', find: '', replace: 'test("description", () => {});' }],
    repositoryOwner: 'Elite-Media-Group', repositoryName: 'csh', githubRepositoryId: '555', baseBranch: 'main', baseSha: SHA, revision: 2,
    state: 'APPROVED', approvedRevision: 2, approvedAt: new Date(), approvedByUserId: 'u1',
  };
  const hash = ownedMediaChangeHash(p as never);
  return { ...p, changeHash: hash, approvedHash: hash };
}

test('no review without update authority, and nothing is spent or read', async () => {
  const f = fakes({ canUpdate: false });
  const gh = github();
  const result = await new OwnedMediaService(db, f.deps(gh, true)).runReview(PRINCIPAL, 'consumersupporthelp');
  assert.deepEqual(result, { ok: false, failure: 'NOT_PERMITTED' });
  assert.equal(f.aiRequests.length, 0);
  assert.equal(gh.calls.length, 0);
});

test('a review uses its own GA4 binding, untrusted pinned files, no secrets, and stores no GA4 values', async () => {
  const f = fakes();
  const gh = github();
  await new OwnedMediaService(db, f.deps(gh, false)).runReview(PRINCIPAL, 'consumersupporthelp');
  assert.deepEqual(f.ga4Calls, ['properties/123:7d', 'properties/123:28d']);
  const items = f.aiRequests[0]!.context.items;
  const fileItems = items.filter((i) => i.sourceRef.startsWith('file:'));
  assert.deepEqual(fileItems.map((i) => i.sourceRef).sort(), ['file:src/app/layout.tsx', 'file:tests/seo.test.ts']);
  assert.ok(fileItems.every((i) => i.trust === 'UNTRUSTED_INPUT'));
  assert.ok(!items.some((i) => /sk-ant-|\.env|deploy\.pem/.test(i.content) && i.sourceRef.startsWith('file:')));
  // Read tokens are read-only; no write token was ever requested for a review.
  assert.ok(gh.calls.filter((c) => c.url.includes('/access_tokens')).every((c) => (c.body as { permissions: { contents: string } }).permissions.contents === 'read'));
  assert.ok(gh.calls.every((c) => c.method === 'GET' || c.url.includes('/access_tokens')));
  const stored = f.recorded[0]!;
  assert.equal(stored.state, 'NOT_PRODUCED');
  assert.match(String(stored.outcomeCode), /REFUSED:BUDGET_DAILY/);
  const text = JSON.stringify([stored.evidence, stored.gaps, stored.sourcePin]);
  assert.doesNotMatch(text, /4210|3100|9800/);
  assert.match(text, /SEARCH_CONSOLE_NOT_BOUND/);
  assert.match(text, /SECRET_FILES_EXCLUDED/);
  assert.match(text, /SECRET_CONTENT_EXCLUDED/);
});

test('approval refuses a moved base and an edited revision', async () => {
  const f = fakes();
  const p = { ...approvedProposal(), state: 'DRAFT' };
  f.setProposal(p);
  const moved = await new OwnedMediaService(db, f.deps(github({ head: 'f'.repeat(40) }), true)).approveProposal(PRINCIPAL, 'prop1', 2, String(p.changeHash), true);
  assert.equal(moved.ok ? 'ok' : moved.failure, 'STALE_BASE');
  const edited = await new OwnedMediaService(db, f.deps(github(), true)).approveProposal(PRINCIPAL, 'prop1', 1, String(p.changeHash), true);
  assert.equal(edited.ok ? 'ok' : edited.failure, 'STALE_REVISION');
  const unconfirmed = await new OwnedMediaService(db, f.deps(github(), true)).approveProposal(PRINCIPAL, 'prop1', 2, String(p.changeHash), false);
  assert.equal(unconfirmed.ok ? 'ok' : unconfirmed.failure, 'NOT_CONFIRMED');
  assert.equal(f.approvals.length, 0);
  const ok = await new OwnedMediaService(db, f.deps(github(), true)).approveProposal(PRINCIPAL, 'prop1', 2, String(p.changeHash), true);
  assert.ok(ok.ok);
  assert.equal(f.approvals.length, 1);
});

test('opening is refused on a preview, and nothing reaches GitHub', async () => {
  const f = fakes();
  f.setProposal(approvedProposal());
  const gh = github();
  const result = await new OwnedMediaService(db, f.deps(gh, false)).openPullRequest(PRINCIPAL, 'prop1', 2, String(approvedProposal().changeHash));
  assert.equal(result.ok ? 'ok' : result.failure, 'PREVIEW_WRITES_DISABLED');
  assert.equal(gh.calls.length, 0);
});

test('opening with a moved base clears the approval and writes nothing', async () => {
  const f = fakes();
  f.setProposal(approvedProposal());
  const gh = github({ head: 'f'.repeat(40) });
  const result = await new OwnedMediaService(db, f.deps(gh, true)).openPullRequest(PRINCIPAL, 'prop1', 2, String(approvedProposal().changeHash));
  assert.equal(result.ok ? 'ok' : result.failure, 'STALE_BASE');
  assert.deepEqual(f.invalidated, ['STALE_BASE']);
  assert.equal(f.claimed.length, 0);
  assert.ok(gh.calls.every((c) => c.method === 'GET' || (c.body as { permissions: { contents: string } }).permissions?.contents === 'read'));
});

test('opening an approved, current change writes one commit on a new branch and a DRAFT pull request only', async () => {
  const f = fakes();
  f.setProposal(approvedProposal());
  const gh = github();
  const result = await new OwnedMediaService(db, f.deps(gh, true)).openPullRequest(PRINCIPAL, 'prop1', 2, String(approvedProposal().changeHash));
  assert.ok(result.ok);
  assert.equal(f.claimed.length, 1);
  const writes = gh.calls.filter((c) => c.method !== 'GET' && !c.url.includes('/access_tokens'));
  assert.deepEqual(writes.map((c) => c.url.replace(/^.*\/repos\/[^/]+\/[^/]+/, '')), ['/git/trees', '/git/commits', '/git/refs', '/pulls']);
  const commit = writes[1]!.body as { parents: string[] };
  assert.deepEqual(commit.parents, [SHA]);
  const ref = writes[2]!.body as { ref: string };
  assert.match(ref.ref, /^refs\/heads\/loop\/owned-media\/prop1-r2$/);
  const pull = writes[3]!.body as { draft: boolean; base: string };
  assert.equal(pull.draft, true);
  assert.equal(pull.base, 'main');
  assert.ok(!gh.calls.some((c) => /\/merge|\/deployments|\/actions/.test(c.url)));
});

test('another organization’s property is not found', async () => {
  const f = fakes();
  const other = { ...PRINCIPAL, organizationId: 'org_b' };
  const result = await new OwnedMediaService(db, f.deps(github(), true)).detail(other, 'consumersupporthelp');
  assert.equal(result.ok ? 'ok' : result.failure, 'NOT_FOUND');
});
