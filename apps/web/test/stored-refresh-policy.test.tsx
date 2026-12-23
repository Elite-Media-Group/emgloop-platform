import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORED_REFRESH_INTERVAL_MS, shouldRefreshStoredView } from '../src/time/stored-refresh-policy';

test('stored views do not refresh on rapid visibility changes or overlapping work', () => {
  const input = { now: 60_000, lastRefresh: 0, pending: false, visible: true, editing: false, assistantOpen: false };
  assert.equal(STORED_REFRESH_INTERVAL_MS, 60_000);
  assert.equal(shouldRefreshStoredView(input), true);
  assert.equal(shouldRefreshStoredView({ ...input, lastRefresh: 60_000 }), false);
  for (const overrides of [{ pending: true }, { visible: false }, { editing: true }, { assistantOpen: true }, { now: 59_999 }]) {
    assert.equal(shouldRefreshStoredView({ ...input, ...overrides }), false);
  }
});
