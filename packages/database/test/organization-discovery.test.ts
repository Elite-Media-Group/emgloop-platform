import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DomainFactsRepository } from '../src/repositories/intelligence/domain-facts.repository';
import { MarketplaceCallRepository } from '../src/repositories/marketplace-call.repository';

test('scheduled discovery groups in the database and preserves predicates, order and limits', async () => {
  const calls: Array<{ model: string; args: unknown }> = [];
  function delegate(model: string) {
    return {
      async groupBy(args: unknown) {
        calls.push({ model, args });
        return [{ organizationId: 'a' }, { organizationId: 'b' }];
      },
      async findMany() { throw Error('discovery must not transfer raw rows'); },
    };
  }
  const prisma = {
    workInstance: delegate('workInstance'), customer: delegate('customer'),
    cognitiveIdentity: delegate('cognitiveIdentity'), integrationEvent: delegate('integrationEvent'),
    creatorProfile: delegate('creatorProfile'), marketplaceCall: delegate('marketplaceCall'),
  };
  const facts = new DomainFactsRepository(prisma as never);
  const marketplace = new MarketplaceCallRepository(prisma as never);
  const since = new Date('2026-12-25T00:00:00Z');
  for (const result of await Promise.all([
    facts.organizationsWithActiveWork(7), facts.organizationsWithCustomers(7),
    facts.organizationsWithParties(7), facts.organizationsWithWebsiteEvents(since, 7),
    facts.organizationsWithCreators(7), marketplace.organizationIdsWithCallsSince(since, 1000),
  ])) assert.deepEqual(result, ['a', 'b']);
  const common = { by: ['organizationId'], orderBy: { organizationId: 'asc' }, take: 7 };
  assert.deepEqual(calls, [
    { model: 'workInstance', args: { ...common, where: { status: 'active' } } },
    { model: 'customer', args: common },
    { model: 'cognitiveIdentity', args: { ...common, where: { establishedAt: { not: null } } } },
    { model: 'integrationEvent', args: { ...common, where: { provider: 'website', occurredAt: { gte: since } } } },
    { model: 'creatorProfile', args: common },
    { model: 'marketplaceCall', args: { ...common, take: 200, where: { sourceOccurredAt: { gte: since } } } },
  ]);
});
