// The repository-mapping runner: dry run writes nothing; a malformed or foreign mapping is refused before any write.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseArgs, runRegisterPropertyRepository, type RunDeps } from './register-property-repository';
import { sourceRepositoryRegistrationProblems } from '../../packages/database/src/repositories/owned-media.repository';

function deps(held: string[] = []) {
  const writes: unknown[] = [];
  const lines: string[] = [];
  const d: RunDeps = {
    organizations: { findBySlug: async (slug) => (slug === 'emg' ? { id: 'o1', slug, status: 'ACTIVE' } : null) },
    registrar: {
      findProperty: async (_o, key) => (key === 'consumersupporthelp' ? { id: 'p1', key } : null),
      heldElsewhere: async () => held,
      problems: sourceRepositoryRegistrationProblems,
      register: async (...args) => { writes.push(args); return { outcome: 'REGISTERED', id: 'm1' }; },
    },
    log: (l) => lines.push(l),
  };
  return { d, writes, lines };
}

const ARGS = ['--organization', 'emg', '--key', 'consumersupporthelp', '--repository', 'Elite-Media-Group/csh', '--installation-id', '42'];

test('a dry run validates and writes nothing', async () => {
  const { d, writes } = deps();
  const r = await runRegisterPropertyRepository(parseArgs([...ARGS, '--dry-run']), d);
  assert.equal(r.outcome, 'WOULD_REGISTER');
  assert.equal(writes.length, 0);
});

test('a real run registers; a foreign repository, an unknown property or a bad shape is refused unwritten', async () => {
  const ok = deps();
  assert.equal((await runRegisterPropertyRepository(parseArgs(ARGS), ok.d)).outcome, 'REGISTERED');
  assert.equal(ok.writes.length, 1);
  for (const [args, held] of [[ARGS, ['REPOSITORY_BOUND_ELSEWHERE']], [[...ARGS.slice(0, 2), '--key', 'nope', ...ARGS.slice(4)], []], [[...ARGS.slice(0, 4), '--repository', 'a/b/c', ...ARGS.slice(6)], []], [[...ARGS, '--base-branch', 'loop/x'], []]] as const) {
    const x = deps([...held]);
    assert.equal((await runRegisterPropertyRepository(parseArgs(args), x.d)).outcome, 'REFUSED');
    assert.equal(x.writes.length, 0);
  }
});
