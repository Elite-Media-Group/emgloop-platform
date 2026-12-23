// Transport-independent authorization boundary for the proposed EMG Loop MCP server.
// No HTTP route, OAuth issuer or production operation is installed by this module.
import type { Action, Resource } from '@emgloop/database';

export type ConnectionPrincipal = Readonly<{
  organizationId: string;
  userId: string;
  connectionId: string;
  systemRole: string;
}>;

type Permission = Readonly<{ resource: Resource; action: Action }>;
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Args = Readonly<Record<string, Json>>;

export type Operation = Readonly<{
  name: string;
  permission: Permission;
  effect: 'read' | 'write';
  // Validate and normalize operation-specific inputs. Reject excess fields.
  parse: (args: unknown) => Args | null;
  execute: (principal: ConnectionPrincipal, args: Args) => Promise<Json>;
}>;

export type GatewayPorts = Readonly<{
  // Must verify token issuer, audience, expiry, connection status and current
  // membership before returning a principal. Never derive it from tool args.
  authenticate: (bearer: string) => Promise<ConnectionPrincipal | null>;
  // Adapter must call the existing IAM resolver at execution time.
  can: (principal: ConnectionPrincipal, permission: Permission) => Promise<boolean>;
  // Must atomically consume a server-issued, single-use human approval bound
  // to this principal, operation and exact normalized args. Never trust a
  // client-supplied boolean or a model's assertion that approval occurred.
  consumeApproval: (
    principal: ConnectionPrincipal, operation: string, args: Args, approvalId: string,
  ) => Promise<boolean>;
}>;

type Failure = 'UNAUTHENTICATED' | 'FORBIDDEN' | 'UNKNOWN_OPERATION' |
  'INVALID_ARGUMENTS' | 'APPROVAL_REQUIRED' | 'EXECUTION_FAILED';
export type OperationResult = { ok: true; value: Json } | { ok: false; code: Failure };
const fail = (code: Failure): OperationResult => ({ ok: false, code });

export function createOperationGateway(operations: readonly Operation[], ports: GatewayPorts) {
  const registry = new Map<string, Operation>();
  for (const operation of operations) {
    if (!operation.name || registry.has(operation.name)) throw new Error('Invalid operation registry');
    // A write cannot accidentally be registered as a read with a write permission.
    if (operation.effect === 'read' && operation.permission.action !== 'view') {
      throw new Error('Read operations require a view permission');
    }
    registry.set(operation.name, Object.freeze({ ...operation, permission: Object.freeze({ ...operation.permission }) }));
  }

  return async (request: Readonly<{
    bearer: string; operation: string; args: unknown; approvalId?: string;
  }>): Promise<OperationResult> => {
    try {
      if (!request.bearer) return fail('UNAUTHENTICATED');
      const principal = await ports.authenticate(request.bearer);
      if (!principal?.userId || !principal.organizationId || !principal.connectionId) {
        return fail('UNAUTHENTICATED');
      }
      const operation = registry.get(request.operation);
      if (!operation) return fail('UNKNOWN_OPERATION');
      if (!(await ports.can(principal, operation.permission))) return fail('FORBIDDEN');
      const args = operation.parse(request.args);
      if (args === null) return fail('INVALID_ARGUMENTS');
      if (operation.effect === 'write') {
        if (!request.approvalId || !(await ports.consumeApproval(
          principal, operation.name, args, request.approvalId,
        ))) return fail('APPROVAL_REQUIRED');
        // Re-check the grant and actor after approval. A revoked/rotated token cannot
        // continue just because its former owner retains the underlying IAM permission.
        const current = await ports.authenticate(request.bearer);
        if (!current || current.connectionId !== principal.connectionId ||
            current.organizationId !== principal.organizationId || current.userId !== principal.userId) return fail('UNAUTHENTICATED');
        if (!(await ports.can(current, operation.permission))) return fail('FORBIDDEN');
        return { ok: true, value: await operation.execute(current, args) };
      }
      // Real operations must reuse their domain service's validation, tenant
      // scope, idempotency, audit and transaction guarantees.
      return { ok: true, value: await operation.execute(principal, args) };
    } catch {
      // Do not reveal token values, database errors or customer records.
      return fail('EXECUTION_FAILED');
    }
  };
}
