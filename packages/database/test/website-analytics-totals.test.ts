import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebsiteAnalyticsRepository } from '../src/repositories/website-analytics.repository';

test('summary totals are exact, scoped, and do not scan event payloads or signal rankings', async () => {
  const start = new Date('2026-12-01T00:00:00Z');
  const end = new Date('2026-12-02T00:00:00Z');
  const org = 'org_test';
  const groups = [
    ['web.page_view', 10], ['web.session_start', 4], ['web.cta_click', 2],
    ['web.phone_click', 3], ['web.form_submit', 1], ['web.appointment_request', 2], ['web.search', 5],
  ] as const;
  const expectedWhere = {
    organizationId: org, provider: 'website',
    OR: [{ occurredAt: { gte: start, lte: end } }, { occurredAt: null, receivedAt: { gte: start, lte: end } }],
  };
  let totalsReads = 0;
  let fullReads = 0;
  const prisma = {
    integrationEvent: {
      async groupBy(args: { where: unknown }) {
        assert.deepEqual(args.where, expectedWhere);
        totalsReads++;
        return groups.map(([eventType, n]) => ({ eventType, _count: { _all: n } }));
      },
      async count(args: { where: { AND: unknown[] } }) {
        assert.deepEqual(args.where.AND[0], expectedWhere);
        return 2; // legacy telemetry formerly stored as page_view
      },
      async findMany() { fullReads++; return []; },
    },
    signal: { async groupBy() { fullReads++; return []; } },
  };
  const repo = new WebsiteAnalyticsRepository(prisma as never);
  const totals = await repo.getWebsiteAnalyticsTotals(org, start, end);
  assert.equal(totalsReads, 1);
  assert.equal(fullReads, 0);
  assert.deepEqual(totals, { events: 27, pageViews: 8, sessions: 4, searches: 5, ctaClicks: 5, formSubmits: 1, appointmentRequests: 2 });
  const full = await repo.getWebsiteAnalytics(org, start, end);
  assert.deepEqual(full.totals, totals);
  assert.ok(fullReads > 0);
});
