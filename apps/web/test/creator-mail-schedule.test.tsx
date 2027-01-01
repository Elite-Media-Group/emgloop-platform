import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCreatorMailSchedule } from '../src/creator/creator-mail-schedule';

test('quiet worker scans coalesce for one minute, but actual work can continue immediately', async () => {
  let clock = 1000, scans = 0, maintenance = 0;
  const gate = createCreatorMailSchedule(() => clock);
  const maintain = async () => { maintenance++; return true; };
  const idle = async () => { scans++; return {}; };
  assert.equal(await gate.maintenance(maintain), true);
  assert.equal(await gate.maintenance(maintain), true);
  assert.deepEqual(await gate.synthesis(idle), {});
  assert.deepEqual(await gate.synthesis(idle), {});
  assert.equal(scans, 1);
  assert.equal(maintenance, 1);
  clock += 60_000;
  const productive = async () => { scans++; return { SYNTHESIS_PROGRESS: 1 }; };
  assert.deepEqual(await gate.synthesis(productive), { SYNTHESIS_PROGRESS: 1 });
  assert.deepEqual(await gate.synthesis(productive), { SYNTHESIS_PROGRESS: 1 });
  assert.equal(scans, 3);
  assert.equal(await gate.maintenance(maintain), true);
  assert.equal(maintenance, 2);
});

test('failed checks and unavailable migrations are never cached', async () => {
  const gate = createCreatorMailSchedule(() => 1000);
  assert.equal(await gate.maintenance(async () => false), false);
  await assert.rejects(gate.maintenance(async () => { throw Error('unavailable'); }));
  assert.equal(await gate.maintenance(async () => true), true);
  await assert.rejects(gate.synthesis(async () => { throw Error('unavailable'); }));
  assert.deepEqual(await gate.synthesis(async () => ({ SYNTHESIZED: 1 })), { SYNTHESIZED: 1 });
});
