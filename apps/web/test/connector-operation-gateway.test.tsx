import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOperationGateway, type ConnectionPrincipal, type Operation, type GatewayPorts } from '../src/connector/operation-gateway';

const principal: ConnectionPrincipal = { organizationId: 'org-a', userId: 'owner-a', connectionId: 'conn-a', systemRole: 'OWNER' };
const secondOwner: ConnectionPrincipal = { ...principal, userId: 'owner-b', connectionId: 'conn-b' };
function fixture(overrides: Partial<GatewayPorts> = {}) {
  let executions = 0;
  const op: Operation = {
    name: 'test_write', permission: { resource: 'customers', action: 'update' }, effect: 'write',
    parse: a => {
      if (!a || typeof a !== 'object' || Array.isArray(a) || Object.keys(a).length !== 1 || !('name' in a) || typeof a.name !== 'string') return null;
      return { name: a.name };
    },
    execute: async (p, a) => { executions++; return { organizationId: p.organizationId, userId: p.userId, name: a.name ?? null }; },
  };
  let available = true;
  const ports: GatewayPorts = {
    authenticate: async token => token === 'owner-a-token' ? principal : token === 'owner-b-token' ? secondOwner : null,
    can: async () => true,
    consumeApproval: async (p, operation, args, approvalId) => {
      if (!available || p.connectionId !== principal.connectionId || operation !== op.name || args.name !== 'test' || approvalId !== 'approval') return false;
      available = false;
      return true;
    },
    ...overrides,
  };
  const run = createOperationGateway([op], ports);
  return { run, op, ports, executions: () => executions };
}
const request = { bearer: 'owner-a-token', operation: 'test_write', args: { name: 'test' }, approvalId: 'approval' };

test('unknown token cannot execute', async () => {
  const f = fixture();
  assert.deepEqual(await f.run({ ...request, bearer: 'bad' }), { ok: false, code: 'UNAUTHENTICATED' });
  assert.equal(f.executions(), 0);
});
test('live denial takes precedence over prior approval', async () => {
  const f = fixture({ can: async () => false });
  assert.deepEqual(await f.run(request), { ok: false, code: 'FORBIDDEN' });
  assert.equal(f.executions(), 0);
});
test('tenant input injection is rejected by strict operation parser', async () => {
  const f = fixture();
  assert.deepEqual(await f.run({ ...request, args: { name: 'test', organizationId: 'org-b' } }), { ok: false, code: 'INVALID_ARGUMENTS' });
  assert.equal(f.executions(), 0);
});
test("Second owner cannot consume first owner's approval", async () => {
  const f = fixture();
  assert.deepEqual(await f.run({ ...request, bearer: 'owner-b-token' }), { ok: false, code: 'APPROVAL_REQUIRED' });
  assert.equal(f.executions(), 0);
});
test('write approval is bound to normalized arguments and single use', async () => {
  const f = fixture();
  assert.deepEqual(await f.run({ ...request, args: { name: 'other' } }), { ok: false, code: 'APPROVAL_REQUIRED' });
  assert.deepEqual(await f.run(request), { ok: true, value: { organizationId: 'org-a', userId: 'owner-a', name: 'test' } });
  assert.deepEqual(await f.run(request), { ok: false, code: 'APPROVAL_REQUIRED' });
  assert.equal(f.executions(), 1);
});
test('unknown operations cannot dispatch arbitrary routes', async () => {
  const f = fixture();
  assert.deepEqual(await f.run({ ...request, operation: 'execute_sql' }), { ok: false, code: 'UNKNOWN_OPERATION' });
});
test('read classification refuses a write permission', () => {
  const f = fixture();
  assert.throws(() => createOperationGateway([{ ...f.op, effect: 'read' }], f.ports));
});
test('permission is checked again before executing an approved write', async () => {
  let calls = 0;
  const f = fixture({ can: async () => ++calls === 1 });
  assert.deepEqual(await f.run(request), { ok: false, code: 'FORBIDDEN' });
  assert.equal(f.executions(), 0);
});

test('revoked grant cannot execute after approval is consumed', async () => {
  let calls = 0;
  const f = fixture({ authenticate: async () => ++calls === 1 ? principal : null });
  assert.deepEqual(await f.run(request), { ok: false, code: 'UNAUTHENTICATED' });
  assert.equal(f.executions(), 0);
});
