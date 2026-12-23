// Delegated credential lookup is deliberately isolated from tenant-domain repositories.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PrismaClient, LoopConnectorGrant } from '@prisma/client';
import { membershipAuthority } from './membership.repository';
import { AuditRepository } from './audit.repository';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const match = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const plus = (now: Date, ms: number) => new Date(now.getTime() + ms);
const ACCESS_MS = 15 * 60_000;
const GRANT_MS = 180 * 24 * 60 * 60_000;
const CODE_MS = 5 * 60_000;
type Principal = { organizationId: string; userId: string };
type Client = { clientId: string; resource: string };
type Tokens = { access_token: string; refresh_token: string; token_type: 'Bearer'; expires_in: number; scope: string };

export const connectorPkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
const tokenResult = (access: string, refresh: string): Tokens => ({
  access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, scope: 'loop:operate',
});

export class ConnectorAuthRepository {
  constructor(private readonly db: PrismaClient) {}

  // One atomic counter per minute shared by server instances. Fixed global token
  // budget complements provider edge rate limits; authentication is still mandatory.
  async takeThrottle(key: string, limit: number, now = new Date()) {
    const windowStart = new Date(Math.floor(now.getTime()/60_000)*60_000);
    const bucket = hash(key);
    const result = await this.db.loopConnectorThrottle.upsert({
      where: { key_windowStart: { key: bucket, windowStart } },
      create: { key: bucket, windowStart },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    if (result.count === 1) await this.db.loopConnectorThrottle.deleteMany({ where: { windowStart: { lt: new Date(windowStart.getTime()-86_400_000) } } });
    return result.count <= limit;
  }

  async issueCode(p: Principal, client: Client & { redirectUri: string; challenge: string }, now = new Date()) {
    const code = secret();
    return this.db.$transaction(async (tx) => {
      const authority = await membershipAuthority(tx, p.organizationId, p.userId, now);
      if (!authority.granted || !['OWNER', 'ADMIN'].includes(authority.systemRole)) return null;
      const grant = await tx.loopConnectorGrant.create({ data: {
        organizationId: p.organizationId, userId: p.userId, clientId: client.clientId, resource: client.resource, redirectUri: client.redirectUri,
        codeHash: hash(code), challenge: client.challenge, codeExpiresAt: plus(now, CODE_MS), expiresAt: plus(now, GRANT_MS),
      } });
      await new AuditRepository(this.db).record({ ...p, action: 'connector.authorized', entityType: 'LoopConnectorGrant', entityId: grant.id }, tx);
      return code;
    });
  }

  private live(grant: LoopConnectorGrant, client: Client, now: Date) {
    return !grant.revokedAt && grant.expiresAt > now && grant.clientId === client.clientId && grant.resource === client.resource;
  }

  async exchange(client: Client & { redirectUri: string; code: string; verifier: string }, allowedUsers: readonly string[], now = new Date()) {
    const access = secret(), refresh = secret();
    return this.db.$transaction(async (tx) => {
      const grant = await tx.loopConnectorGrant.findUnique({ where: { codeHash: hash(client.code) } });
      if (!grant || !this.live(grant, client, now) || grant.codeExpiresAt <= now ||
          grant.redirectUri !== client.redirectUri || !grant.challenge ||
          !match(grant.challenge, connectorPkceChallenge(client.verifier)) ||
          !allowedUsers.includes(grant.userId)) return null;
      const authority = await membershipAuthority(tx, grant.organizationId, grant.userId, now);
      if (!authority.granted || !['OWNER', 'ADMIN'].includes(authority.systemRole)) return null;
      const changed = await tx.loopConnectorGrant.updateMany({
        where: { id: grant.id, codeHash: hash(client.code), revokedAt: null, codeExpiresAt: { gt: now } },
        data: { codeHash: null, challenge: null, accessHash: hash(access), accessExpiresAt: plus(now, ACCESS_MS), lastUsedAt: now },
      });
      if (changed.count !== 1) return null;
      await tx.loopConnectorRefreshToken.create({ data: { grantId: grant.id, hash: hash(refresh) } });
      return tokenResult(access, refresh);
    });
  }

  async refresh(client: Client & { token: string }, allowedUsers: readonly string[], now = new Date()) {
    const access = secret(), refresh = secret();
    return this.db.$transaction(async (tx) => {
      const old = await tx.loopConnectorRefreshToken.findUnique({ where: { hash: hash(client.token) }, include: { grant: true } });
      if (!old || !this.live(old.grant, client, now) || !allowedUsers.includes(old.grant.userId)) return null;
      const authority = await membershipAuthority(tx, old.grant.organizationId, old.grant.userId, now);
      if (!authority.granted || !['OWNER', 'ADMIN'].includes(authority.systemRole)) return null;
      const consumed = await tx.loopConnectorRefreshToken.updateMany({ where: { hash: old.hash, usedAt: null }, data: { usedAt: now } });
      if (consumed.count !== 1) {
        // Reused refresh token: revoke the whole family, including its latest access token.
        await tx.loopConnectorGrant.updateMany({ where: { id: old.grantId, revokedAt: null }, data: { revokedAt: now, accessHash: null } });
        return null;
      }
      const changed = await tx.loopConnectorGrant.updateMany({
        where: { id: old.grantId, revokedAt: null, expiresAt: { gt: now } },
        data: { accessHash: hash(access), accessExpiresAt: plus(now, ACCESS_MS), expiresAt: plus(now, GRANT_MS), lastUsedAt: now },
      });
      if (changed.count !== 1) return null;
      await tx.loopConnectorRefreshToken.create({ data: { grantId: old.grantId, hash: hash(refresh) } });
      return tokenResult(access, refresh);
    });
  }

  async authenticate(token: string, client: Client, allowedUsers: readonly string[], now = new Date()) {
    const grant = await this.db.loopConnectorGrant.findUnique({ where: { accessHash: hash(token) } });
    if (!grant || !this.live(grant, client, now) || !grant.accessExpiresAt || grant.accessExpiresAt <= now || !allowedUsers.includes(grant.userId)) return null;
    const authority = await membershipAuthority(this.db, grant.organizationId, grant.userId, now);
    if (!authority.granted || !['OWNER', 'ADMIN'].includes(authority.systemRole)) return null;
    return { organizationId: grant.organizationId, userId: grant.userId, connectionId: grant.id, systemRole: authority.systemRole };
  }

  list(p: Principal) {
    return this.db.loopConnectorGrant.findMany({ where: { organizationId: p.organizationId, userId: p.userId, accessExpiresAt: { not: null } },
      select: { id: true, clientId: true, createdAt: true, lastUsedAt: true, expiresAt: true, revokedAt: true },
      orderBy: { createdAt: 'desc' }, take: 50 });
  }

  async revoke(p: Principal, id: string, now = new Date()) {
    return this.db.$transaction(async tx => {
      const result = await tx.loopConnectorGrant.updateMany({ where: { organizationId: p.organizationId, userId: p.userId, id, revokedAt: null }, data: { revokedAt: now, accessHash: null, codeHash: null } });
      if (result.count === 1) await new AuditRepository(this.db).record({ ...p, action: 'connector.revoked', entityType: 'LoopConnectorGrant', entityId: id }, tx);
      return result.count === 1;
    });
  }

  async requestApproval(p: Principal & { connectionId: string }, operation: string, argumentHash: string, summary: string, now = new Date()) {
    const grant = await this.db.loopConnectorGrant.findFirst({ where: { id: p.connectionId, organizationId: p.organizationId, userId: p.userId, revokedAt: null, expiresAt: { gt: now } } });
    if (!grant) return null;
    return this.db.loopConnectorApproval.create({ data: { grantId: grant.id, operation, argumentHash, summary, expiresAt: plus(now, 10 * 60_000) }, select: { id: true, expiresAt: true } });
  }

  listApprovals(p: Principal, now = new Date()) {
    return this.db.loopConnectorApproval.findMany({ where: { grant: { organizationId: p.organizationId, userId: p.userId, revokedAt: null, expiresAt: { gt: now } }, expiresAt: { gt: now }, usedAt: null },
      select: { id: true, operation: true, summary: true, expiresAt: true, approvedAt: true }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  async approve(p: Principal, id: string, now = new Date()) {
    const result = await this.db.loopConnectorApproval.updateMany({ where: { id, grant: { organizationId: p.organizationId, userId: p.userId, revokedAt: null, expiresAt: { gt: now } }, expiresAt: { gt: now }, approvedAt: null, usedAt: null }, data: { approvedAt: now } });
    return result.count === 1;
  }

  async consumeApproval(p: Principal & { connectionId: string }, operation: string, argumentHash: string, approvalId: string, now = new Date()) {
    const result = await this.db.loopConnectorApproval.updateMany({ where: { id: approvalId, grantId: p.connectionId, grant: { organizationId: p.organizationId, userId: p.userId, revokedAt: null, expiresAt: { gt: now } },
      operation, argumentHash, expiresAt: { gt: now }, approvedAt: { not: null }, usedAt: null }, data: { usedAt: now } });
    return result.count === 1;
  }
}
