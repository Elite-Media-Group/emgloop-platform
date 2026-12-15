// Search Console organization grant, against a REAL Postgres with every migration applied.
//
// OPT-IN AND LOCAL ONLY: runs only when LOOP_TEST_POSTGRES_URL names localhost/127.0.0.1 (a disposable database;
// see google-connection.postgres.test.ts for the recipe). CI: docs/pending-workflows/owned-media-search-ci.yml (not installed yet).
//
// WHAT IT PROVES, THAT THE IN-MEMORY DOUBLE CANNOT.
//   - Postgres admits a Search Console attempt ONLY as `GOOGLE_SEARCH_CONSOLE` + exactly ['google_search_console']
//     (migration 20261215000000), still admits GA4 and Workspace attempts, and refuses every mixed pair -- even
//     when the repository is bypassed.
//   - The repository's attempt is single-use, session-bound and organization-scoped against the real schema, and
//     neither the GA4 nor the Workspace consumer can complete it.
//   - GA4 and Search Console credentials are two rows of one organization; disconnecting one leaves the other.
//   - The Workspace revoke guard sees a live Search Console holder.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

import { GoogleAnalyticsRepository } from '../src/repositories/google-analytics.repository';
import { GoogleConnectionRepository } from '../src/repositories/google-connection.repository';
import { GoogleSearchConsoleRepository, googleSearchConsoleGrantHeld } from '../src/repositories/google-search-console.repository';
import { OrganizationCredentialSealer } from '../src/services/connections/organization-credential-sealer';

const URL = process.env.LOOP_TEST_POSTGRES_URL ?? '';
const LOCAL = /^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL);
const skip = !URL ? 'LOOP_TEST_POSTGRES_URL is not set' : !LOCAL ? 'refusing a non-local database' : false;
const NOW = new Date('2026-12-15T12:00:00Z');
const hex = () => randomBytes(32).toString('hex');
const sha = (v: string) => createHash('sha256').update(v, 'utf8').digest('hex');

async function tenant(prisma: PrismaClient, label: string) {
  const organizationId = `org_gsc_${label}_${randomUUID()}`;
  await prisma.organization.create({ data: { id: organizationId, name: `GSC ${label}`, slug: organizationId } });
  const userId = `user_gsc_${label}_${randomUUID()}`;
  await prisma.user.create({ data: { id: userId, organizationId, email: `${userId}@example.test`, name: 'GSC test', status: 'ACTIVE', metadata: { systemRole: 'ADMIN' } } });
  await prisma.organizationMembership.create({ data: { organizationId, userId, systemRole: 'ADMIN', status: 'ACTIVE' } });
  const session = await prisma.userSession.create({ data: { organizationId, userId, tokenHash: hex(), expiresAt: new Date('2099-01-01T00:00:00Z') } });
  return { organizationId, userId, sessionId: session.id };
}

test('Postgres admits exactly the Search Console attempt pair, and the repository lifecycle holds', { skip }, async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: URL } } });
  const a = await tenant(prisma, 'a');
  const b = await tenant(prisma, 'b');
  try {
    const raw = (returnTo: string, capabilities: string[]) =>
      prisma.googleOAuthState.create({
        data: { organizationId: a.organizationId, userId: a.userId, sessionId: a.sessionId, stateHash: hex(), nonceHash: hex(), capabilities, returnTo, expiresAt: new Date(NOW.getTime() + 600_000), createdAt: NOW },
      });
    // Admitted.
    await raw('GOOGLE_SEARCH_CONSOLE', ['google_search_console']);
    await raw('GOOGLE_ANALYTICS', ['google_analytics']);
    await raw('CONNECTIONS', ['gmail', 'calendar']);
    // Refused by the CHECKs, whatever the caller.
    for (const [returnTo, caps] of [
      ['GOOGLE_SEARCH_CONSOLE', ['google_analytics']],
      ['GOOGLE_SEARCH_CONSOLE', ['google_search_console', 'gmail']],
      ['GOOGLE_SEARCH_CONSOLE', ['google_search_console', 'google_search_console']],
      ['GOOGLE_SEARCH_CONSOLE', []],
      ['GOOGLE_ANALYTICS', ['google_search_console']],
      ['CONNECTIONS', ['google_search_console']],
      ['ONBOARDING', ['gmail', 'google_search_console']],
      ['SEARCH_CONSOLE', ['google_search_console']],
    ] as const) {
      await assert.rejects(raw(returnTo, [...caps]), undefined, `${returnTo} ${caps.join(',')}`);
    }

    const gsc = new GoogleSearchConsoleRepository(prisma);
    const stateHash = sha(`state-${randomUUID()}`);
    assert.equal(await gsc.openState(a.organizationId, a.userId, { sessionId: a.sessionId, stateHash, verifierHash: hex(), now: NOW }), 'OPENED');
    // Neither GA4 nor Workspace can complete it; a failed foreign consume burns nothing of ours.
    assert.equal(await new GoogleAnalyticsRepository(prisma).consumeState(a.organizationId, a.userId, a.sessionId, stateHash, NOW), null);
    assert.equal(await gsc.consumeState(b.organizationId, a.userId, a.sessionId, stateHash, NOW), null);
    assert.equal(await gsc.consumeState(a.organizationId, a.userId, 'other-session', stateHash, NOW), null);
    const consumed = await Promise.all(Array.from({ length: 4 }, () => gsc.consumeState(a.organizationId, a.userId, a.sessionId, stateHash, NOW)));
    assert.equal(consumed.filter(Boolean).length, 1, 'single use under concurrency');
    // The Workspace consumer refuses a Search Console attempt outright.
    const foreign = sha(`state-${randomUUID()}`);
    await gsc.openState(a.organizationId, a.userId, { sessionId: a.sessionId, stateHash: foreign, verifierHash: hex(), now: NOW });
    assert.equal(await new GoogleConnectionRepository(prisma).consumeState(a.organizationId, a.userId, a.sessionId, foreign, NOW), null);

    // Two separate credentials in one organization; neither is the other.
    const sealer = new OrganizationCredentialSealer(randomBytes(32));
    const ga4 = new GoogleAnalyticsRepository(prisma);
    const actor = { userId: a.userId, name: 'GSC test' };
    const subjectHash = sha('google-sub-gsc-test');
    await ga4.storeGrant(a.organizationId, { sealed: sealer.seal({ organizationId: a.organizationId, provider: 'ga4', credentialKind: 'OAUTH_REFRESH_TOKEN' }, 'refresh-ga4'), scopes: ['https://www.googleapis.com/auth/analytics.readonly'], accountId: '1', googleSubjectHash: null, now: NOW }, actor);
    await gsc.storeOrganizationGrant(a.organizationId, { sealed: sealer.seal({ organizationId: a.organizationId, provider: 'google_search_console', credentialKind: 'OAUTH_REFRESH_TOKEN' }, 'refresh-gsc'), scopes: ['https://www.googleapis.com/auth/webmasters.readonly'], googleSubjectHash: subjectHash, now: NOW }, actor);
    const rows = await prisma.providerConnection.findMany({ where: { organizationId: a.organizationId }, select: { provider: true, category: true, scopes: true } });
    assert.deepEqual(rows.map((r) => r.provider).sort(), ['ga4', 'google_search_console']);
    assert.equal(await gsc.sealedCredential(b.organizationId), null, 'another organization sees nothing');
    assert.equal(await googleSearchConsoleGrantHeld(prisma, { organizationId: b.organizationId, userId: b.userId, googleSubjectHash: subjectHash }), true, 'held by Google account, whichever org asks');
    assert.equal(await new GoogleConnectionRepository(prisma).analyticsGrantHeld(a.organizationId, a.userId, 'google-sub-gsc-test'), true);

    assert.equal(await gsc.removeCredential(b.organizationId, actor, NOW), false);
    assert.equal(await gsc.removeCredential(a.organizationId, actor, NOW), true);
    assert.equal(await gsc.sealedCredential(a.organizationId), null);
    assert.ok(await ga4.sealedCredential(a.organizationId), 'GA4 credential untouched');
    assert.equal(await googleSearchConsoleGrantHeld(prisma, { organizationId: a.organizationId, userId: a.userId, googleSubjectHash: subjectHash }), false);
    assert.equal(await prisma.auditLog.count({ where: { organizationId: a.organizationId, action: { startsWith: 'google_search_console.' } } }), 2);
  } finally {
    await prisma.organization.deleteMany({ where: { id: { in: [a.organizationId, b.organizationId] } } });
    await prisma.$disconnect();
  }
});
