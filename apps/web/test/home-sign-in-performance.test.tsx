import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { refreshHomeSources } from '../src/time/home-refresh';

const source = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('Home first render uses stored calendar and mail, without provider or attention refresh', () => {
  const home = source('app/app/page.tsx');
  assert.match(home, /loadYourDay\(principal, \{ allowRefresh: false \}\)/);
  assert.match(home, /loadMailDashboard\(principal, \{[^}]*allowRefresh: false, refreshAttention: false/);
  assert.match(home, /creatorSeat \? <StoredDataRefresh \/> : <HomeDataRefresh \/>/);
  assert.match(source('daily-loop/mail-dashboard.ts'), /if \(options\.refreshAttention \?\? true\) await loadMailAttention/);
  assert.doesNotMatch(home, /refreshHomeOnVisit\(/);
});

test('deferred refresh has no client-supplied principal and retains visit limits', () => {
  const action = source('daily-loop/home-visit-refresh-action.ts');
  assert.match(action, /refreshHomeOnVisit\(\)/);
  assert.match(action, /if \(!session \|\| await creatorSeatOf\(session\)\) return false/);
  assert.match(action, /organizationId: session\.organizationId, userId: session\.userId/);
  assert.match(source('daily-loop/your-day.ts'), /export async function refreshCalendarOnVisit[\s\S]*?shouldRefreshOnVisit[\s\S]*?syncEmployeeCalendar\(principal\)/);
  assert.match(source('daily-loop/mail.ts'), /export async function refreshMailOnVisit[\s\S]*?shouldRefreshWorkSourceOnVisit[\s\S]*?refreshEmployeeGmail\(principal\)/);
  assert.match(source('daily-loop/mail.ts'), /if \(await refreshEmployeeGmail\(principal\)\) await loadMailAttention\(principal\)/);
  const client = source('time/HomeDataRefresh.tsx');
  assert.match(client, /setTimeout\(refresh, INITIAL_DELAY_MS\)/);
  assert.match(client, /pending: pending \|\| inFlight\.current/);
  assert.match(client, /!active \|\| \(initial && !changed\)/);
});

test('deferred providers start concurrently and one failure does not prevent the other', async () => {
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => { release = resolve; });
  let started = false;
  const result = refreshHomeSources(async () => { await barrier; throw new Error('offline'); }, async () => {
    started = true;
    release();
    return true;
  });
  assert.equal(await result, true);
  assert.equal(started, true);
  assert.equal(await refreshHomeSources(async () => false, async () => false), false);
  assert.equal(await refreshHomeSources(async () => true, async () => false), true);
  assert.equal(await refreshHomeSources(async () => { throw new Error('offline'); }, async () => false), true);
});
