// GoogleAnalyticsRepository -- the organization's read-only GA4 connection (Owned Media, 2026-12-14).
//
// NO NEW TABLE. Two existing, already-governed tables carry it:
//
//   google_oauth_states   a connect attempt: hashed single-use state, bound to organization, person (via the
//                         membership FK) and the SIGNED SESSION (via the session FK), ten minutes. A GA4
//                         attempt is told apart by its return target and capability (`GOOGLE_ANALYTICS` /
//                         `google_analytics`), which the Workspace connection's own consumer refuses -- so a
//                         GA4 state can never complete a Workspace connect, nor the other way round. The
//                         `nonceHash` column holds the SHA-256 of the PKCE verifier.
//   provider_connections  the credential: ONE row per organization (provider `ga4`, category ANALYTICS), the
//                         refresh token sealed by OrganizationCredentialSealer and bound to the organization,
//                         provider and credential kind. `scopes` records what Google granted (exactly
//                         analytics.readonly). The metadata bag is MERGED, never replaced.
//
// Every read and write names the organization first and resolves within it: another organization's row is
// not-found. Nothing here holds a raw token.

import type { Prisma, PrismaClient } from '@prisma/client';
import { GOOGLE_ANALYTICS_CONNECTION } from '@emgloop/shared';

import type { SealedOrganizationCredential } from '../services/connections/organization-credential-sealer';
import { AuditRepository } from './audit.repository';

export const GOOGLE_ANALYTICS_STATE_RETURN_TO = 'GOOGLE_ANALYTICS';
export const GOOGLE_ANALYTICS_STATE_CAPABILITY = 'google_analytics';
export const GOOGLE_ANALYTICS_STATE_LIFETIME_MS = 10 * 60 * 1000;
export const GOOGLE_ANALYTICS_MAX_OPEN_STATES = 5;

export const GOOGLE_ANALYTICS_AUDIT_ACTIONS = Object.freeze({
  connected: 'google_analytics.connected',
  disconnected: 'google_analytics.disconnected',
});

const KEY = { category: GOOGLE_ANALYTICS_CONNECTION.category, provider: GOOGLE_ANALYTICS_CONNECTION.provider } as const;
const FAILURE_CLASS = /^[A-Z][A-Z0-9_]{1,63}$/;

export interface GoogleAnalyticsActor {
  readonly userId: string;
  readonly name?: string | null;
}

export interface GoogleAnalyticsConnectionFacts {
  readonly id: string;
  readonly status: string;
  readonly hasCredential: boolean;
  readonly scopes: readonly string[];
  readonly connectedAt: Date | null;
  readonly connectedByUserId: string | null;
  readonly revokedAt: Date | null;
  readonly lastAttemptAt: Date | null;
  readonly lastSucceededAt: Date | null;
  readonly lastFailureClass: string | null;
  readonly backoffUntil: Date | null;
  /** The Analytics account the credential was granted for. */
  readonly accountId: string | null;
}

export interface GoogleAnalyticsGrantToStore {
  readonly sealed: SealedOrganizationCredential;
  readonly scopes: readonly string[];
  readonly accountId: string;
  /** SHA-256 (hex) of the Google account's `sub`, when tokeninfo reported it. Never the raw id. */
  readonly googleSubjectHash: string | null;
  readonly now: Date;
}

type Metadata = Record<string, unknown>;
const meta = (value: unknown): Metadata => (value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Metadata) } : {});

export class GoogleAnalyticsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // -- Connect attempts ------------------------------------------------------------------------------------

  /** Record a GA4 connect attempt. Spent/expired GA4 attempts of this person are cleared first. */
  async openState(
    organizationId: string,
    userId: string,
    attempt: { readonly sessionId: string; readonly stateHash: string; readonly verifierHash: string; readonly now: Date },
  ): Promise<'OPENED' | 'TOO_MANY_ATTEMPTS'> {
    const mine = { organizationId, userId, returnTo: GOOGLE_ANALYTICS_STATE_RETURN_TO };
    return this.prisma.$transaction(async (tx) => {
      await tx.googleOAuthState.deleteMany({ where: { ...mine, OR: [{ consumedAt: { not: null } }, { expiresAt: { lte: attempt.now } }] } });
      const open = await tx.googleOAuthState.count({ where: mine });
      if (open >= GOOGLE_ANALYTICS_MAX_OPEN_STATES) return 'TOO_MANY_ATTEMPTS' as const;
      await tx.googleOAuthState.create({
        data: {
          organizationId,
          userId,
          sessionId: attempt.sessionId,
          stateHash: attempt.stateHash,
          nonceHash: attempt.verifierHash,
          capabilities: [GOOGLE_ANALYTICS_STATE_CAPABILITY],
          returnTo: GOOGLE_ANALYTICS_STATE_RETURN_TO,
          expiresAt: new Date(attempt.now.getTime() + GOOGLE_ANALYTICS_STATE_LIFETIME_MS),
          createdAt: attempt.now,
        },
      });
      return 'OPENED' as const;
    });
  }

  /**
   * Consume a GA4 attempt exactly once: same organization, same person, SAME SESSION, a GA4 attempt, not
   * expired, not used. Anything else is null, and which check failed is not reported.
   */
  async consumeState(organizationId: string, userId: string, sessionId: string, stateHash: string, now: Date): Promise<{ readonly verifierHash: string } | null> {
    const where = { organizationId, userId, sessionId, stateHash, returnTo: GOOGLE_ANALYTICS_STATE_RETURN_TO };
    const { count } = await this.prisma.googleOAuthState.updateMany({ where: { ...where, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
    if (count !== 1) return null;
    const row = await this.prisma.googleOAuthState.findFirst({ where, select: { nonceHash: true, capabilities: true } });
    if (!row || row.capabilities.length !== 1 || row.capabilities[0] !== GOOGLE_ANALYTICS_STATE_CAPABILITY) return null;
    return { verifierHash: row.nonceHash };
  }

  // -- The organization's credential -------------------------------------------------------------------------

  async facts(organizationId: string): Promise<GoogleAnalyticsConnectionFacts | null> {
    const row = await this.prisma.providerConnection.findFirst({ where: { organizationId, ...KEY } });
    if (!row) return null;
    const m = meta(row.metadata);
    return {
      id: row.id,
      status: row.status,
      hasCredential: !row.revokedAt && !!row.secretSealed && !!row.sealVersion && !!row.keyRef,
      scopes: row.scopes ?? [],
      connectedAt: row.connectedAt,
      connectedByUserId: row.connectedByUserId,
      revokedAt: row.revokedAt,
      lastAttemptAt: row.lastAttemptAt,
      lastSucceededAt: row.lastSucceededAt,
      lastFailureClass: row.lastFailureClass,
      backoffUntil: row.backoffUntil,
      accountId: typeof m.googleAnalyticsAccountId === 'string' ? m.googleAnalyticsAccountId : null,
    };
  }

  /** The sealed credential, or null when none is live. */
  async sealedCredential(organizationId: string): Promise<SealedOrganizationCredential | null> {
    const row = await this.prisma.providerConnection.findFirst({ where: { organizationId, ...KEY } });
    if (!row || row.revokedAt || !row.secretSealed || !row.sealVersion || !row.keyRef || row.credentialKind !== GOOGLE_ANALYTICS_CONNECTION.credentialKind) return null;
    return { sealVersion: row.sealVersion, keyRef: row.keyRef, sealed: new Uint8Array(row.secretSealed) };
  }

  /**
   * Store (or replace) the organization's GA4 credential, with an audit row, in one transaction. Health is
   * reset: the connection reads CONNECTED only after its first successful read.
   */
  async storeGrant(organizationId: string, grant: GoogleAnalyticsGrantToStore, actor: GoogleAnalyticsActor): Promise<{ readonly id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.providerConnection.findFirst({ where: { organizationId, ...KEY }, select: { id: true, metadata: true } });
      const metadata = {
        ...meta(existing?.metadata),
        googleAnalyticsAccountId: grant.accountId,
        googleSubjectHash: grant.googleSubjectHash,
        grantedAt: grant.now.toISOString(),
      } as Prisma.InputJsonValue;
      const data = {
        displayName: 'Google Analytics 4',
        status: 'PENDING' as const,
        credentialKind: GOOGLE_ANALYTICS_CONNECTION.credentialKind,
        secretSealed: Buffer.from(grant.sealed.sealed),
        sealVersion: grant.sealed.sealVersion,
        keyRef: grant.sealed.keyRef,
        scopes: [...grant.scopes],
        connectedAt: grant.now,
        connectedByUserId: actor.userId,
        revokedAt: null,
        lastAttemptAt: null,
        lastSucceededAt: null,
        lastFailureClass: null,
        backoffUntil: null,
        metadata,
      };
      const row = existing
        ? await tx.providerConnection.update({ where: { id: existing.id }, data, select: { id: true } })
        : await tx.providerConnection.create({ data: { organizationId, ...KEY, ...data }, select: { id: true } });
      await new AuditRepository(this.prisma).record(
        {
          organizationId,
          userId: actor.userId,
          actorType: 'HUMAN_AGENT',
          actorName: actor.name ?? undefined,
          action: GOOGLE_ANALYTICS_AUDIT_ACTIONS.connected,
          entityType: 'provider_connection',
          entityId: row.id,
          metadata: { provider: KEY.provider, scopes: [...grant.scopes], accountId: grant.accountId, replaced: existing !== null },
        },
        tx,
      );
      return row;
    });
  }

  /** Record one read attempt. A success marks the connection CONNECTED; a failure keeps its last success. */
  async recordAttempt(organizationId: string, attempt: { readonly succeeded: true; readonly at: Date } | { readonly succeeded: false; readonly at: Date; readonly failureClass: string }): Promise<boolean> {
    if (!attempt.succeeded && !FAILURE_CLASS.test(attempt.failureClass)) throw new Error('invalid failure class');
    const { count } = await this.prisma.providerConnection.updateMany({
      where: { organizationId, ...KEY, revokedAt: null, secretSealed: { not: null } },
      data: attempt.succeeded
        ? { lastAttemptAt: attempt.at, lastSucceededAt: attempt.at, lastFailureClass: null, backoffUntil: null, status: 'CONNECTED' }
        : { lastAttemptAt: attempt.at, lastFailureClass: attempt.failureClass },
    });
    return count === 1;
  }

  /**
   * Remove Loop's copy: the sealed bytes are deleted, not flagged. Google is NOT asked to revoke -- the OAuth
   * client is shared with Workspace, and a Google revoke would end that grant too. False when nothing was live.
   */
  async removeCredential(organizationId: string, actor: GoogleAnalyticsActor, at: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.providerConnection.findFirst({ where: { organizationId, ...KEY, revokedAt: null, secretSealed: { not: null } }, select: { id: true, metadata: true } });
      if (!row) return false;
      await tx.providerConnection.update({
        where: { id: row.id },
        data: {
          secretSealed: null,
          sealVersion: null,
          keyRef: null,
          credentialKind: null,
          scopes: [],
          revokedAt: at,
          status: 'DISCONNECTED',
          metadata: { ...meta(row.metadata), googleSubjectHash: null } as Prisma.InputJsonValue,
        },
      });
      await new AuditRepository(this.prisma).record(
        {
          organizationId,
          userId: actor.userId,
          actorType: 'HUMAN_AGENT',
          actorName: actor.name ?? undefined,
          action: GOOGLE_ANALYTICS_AUDIT_ACTIONS.disconnected,
          entityType: 'provider_connection',
          entityId: row.id,
          metadata: { provider: KEY.provider, credentialDeleted: true, googleRevokeRequested: false },
        },
        tx,
      );
      return true;
    });
  }
}

/**
 * Whether a live GA4 credential is known to be held through this Google account (by its hashed `sub`), or --
 * when Google did not report a `sub` at connect time -- was connected by this person in this organization.
 * Asked by the Workspace connection before it revokes at Google on the shared OAuth client. Yes/no only.
 */
export async function googleAnalyticsGrantHeld(
  prisma: PrismaClient,
  holder: { readonly organizationId: string; readonly userId: string; readonly googleSubjectHash: string },
): Promise<boolean> {
  if (!('providerConnection' in prisma)) return false;
  const live = { ...KEY, revokedAt: null, secretSealed: { not: null } };
  const bySubject = await prisma.providerConnection.findFirst({
    where: { ...live, metadata: { path: ['googleSubjectHash'], equals: holder.googleSubjectHash } },
    select: { id: true },
  });
  if (bySubject) return true;
  const byPerson = await prisma.providerConnection.findFirst({
    where: { ...live, organizationId: holder.organizationId, connectedByUserId: holder.userId },
    select: { id: true, metadata: true },
  });
  return !!byPerson && typeof meta(byPerson.metadata).googleSubjectHash !== 'string';
}
