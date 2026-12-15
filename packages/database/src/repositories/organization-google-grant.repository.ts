// OrganizationGoogleGrantRepository -- ONE persistence path for an organization-owned, single-scope, read-only
// Google grant on the shared Workspace OAuth client (2026-12-15). GA4 (`ga4`) and Search Console
// (`google_search_console`) are both instances of it, each with its own spec; neither can read or consume the
// other's rows.
//
// NO NEW TABLE. Two existing, already-governed tables carry it:
//
//   google_oauth_states   a connect attempt: hashed single-use state, bound to organization, person (via the
//                         membership FK) and the SIGNED SESSION (via the session FK), ten minutes. Each grant
//                         kind is told apart by its own return target and single capability (Postgres CHECK
//                         `google_oauth_states_capabilities_check` admits exactly those pairs), which the
//                         Workspace consumer refuses -- so an attempt of one kind can never complete another.
//                         `nonceHash` holds the SHA-256 of the PKCE verifier.
//   provider_connections  the credential: ONE row per organization and provider (category ANALYTICS), the refresh
//                         token sealed by OrganizationCredentialSealer and bound to organization, provider and
//                         credential kind. `scopes` records what Google granted. The metadata bag is MERGED.
//
// Every read and write names the organization first and resolves within it: another organization's row is
// not-found. Nothing here holds a raw token.

import type { Prisma, PrismaClient } from '@prisma/client';

import type { SealedOrganizationCredential } from '../services/connections/organization-credential-sealer';
import { AuditRepository } from './audit.repository';

export interface OrganizationGoogleGrantSpec {
  readonly provider: string;
  readonly category: 'ANALYTICS';
  readonly credentialKind: string;
  readonly displayName: string;
  /** google_oauth_states.returnTo for this kind; the Postgres CHECK pairs it with `capability`. */
  readonly returnTo: string;
  readonly capability: string;
  readonly audit: { readonly connected: string; readonly disconnected: string };
  readonly maxOpenStates: number;
  readonly stateLifetimeMs: number;
}

const FAILURE_CLASS = /^[A-Z][A-Z0-9_]{1,63}$/;

export interface OrganizationGoogleGrantActor {
  readonly userId: string;
  readonly name?: string | null;
}

export interface OrganizationGoogleGrantFacts {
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
  /** The merged metadata bag (non-secret facts only). */
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface OrganizationGoogleGrantToStore {
  readonly sealed: SealedOrganizationCredential;
  readonly scopes: readonly string[];
  /** SHA-256 (hex) of the Google account's `sub`, when tokeninfo reported it. Never the raw id. */
  readonly googleSubjectHash: string | null;
  readonly now: Date;
  /** Non-secret facts merged into the metadata bag. */
  readonly metadata?: Readonly<Record<string, string>>;
  /** Non-secret facts recorded on the audit row (default: `metadata`). */
  readonly auditMetadata?: Readonly<Record<string, string>>;
}

type Metadata = Record<string, unknown>;
export const mergeableMetadata = (value: unknown): Metadata => (value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Metadata) } : {});

export class OrganizationGoogleGrantRepository {
  constructor(
    protected readonly prisma: PrismaClient,
    readonly spec: OrganizationGoogleGrantSpec,
  ) {}

  private get key() {
    return { category: this.spec.category, provider: this.spec.provider } as const;
  }

  // -- Connect attempts ------------------------------------------------------------------------------------

  /** Record a connect attempt of this kind. Spent/expired attempts of this person and kind are cleared first. */
  async openState(
    organizationId: string,
    userId: string,
    attempt: { readonly sessionId: string; readonly stateHash: string; readonly verifierHash: string; readonly now: Date },
  ): Promise<'OPENED' | 'TOO_MANY_ATTEMPTS'> {
    const mine = { organizationId, userId, returnTo: this.spec.returnTo };
    return this.prisma.$transaction(async (tx) => {
      await tx.googleOAuthState.deleteMany({ where: { ...mine, OR: [{ consumedAt: { not: null } }, { expiresAt: { lte: attempt.now } }] } });
      const open = await tx.googleOAuthState.count({ where: mine });
      if (open >= this.spec.maxOpenStates) return 'TOO_MANY_ATTEMPTS' as const;
      await tx.googleOAuthState.create({
        data: {
          organizationId,
          userId,
          sessionId: attempt.sessionId,
          stateHash: attempt.stateHash,
          nonceHash: attempt.verifierHash,
          capabilities: [this.spec.capability],
          returnTo: this.spec.returnTo,
          expiresAt: new Date(attempt.now.getTime() + this.spec.stateLifetimeMs),
          createdAt: attempt.now,
        },
      });
      return 'OPENED' as const;
    });
  }

  /**
   * Consume an attempt of this kind exactly once: same organization, same person, SAME SESSION, not expired, not
   * used. Anything else is null, and which check failed is not reported.
   */
  async consumeState(organizationId: string, userId: string, sessionId: string, stateHash: string, now: Date): Promise<{ readonly verifierHash: string } | null> {
    const where = { organizationId, userId, sessionId, stateHash, returnTo: this.spec.returnTo };
    const { count } = await this.prisma.googleOAuthState.updateMany({ where: { ...where, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
    if (count !== 1) return null;
    const row = await this.prisma.googleOAuthState.findFirst({ where, select: { nonceHash: true, capabilities: true } });
    if (!row || row.capabilities.length !== 1 || row.capabilities[0] !== this.spec.capability) return null;
    return { verifierHash: row.nonceHash };
  }

  // -- The organization's credential -------------------------------------------------------------------------

  async grantFacts(organizationId: string): Promise<OrganizationGoogleGrantFacts | null> {
    const row = await this.prisma.providerConnection.findFirst({ where: { organizationId, ...this.key } });
    if (!row) return null;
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
      metadata: mergeableMetadata(row.metadata),
    };
  }

  /** The sealed credential, or null when none is live. */
  async sealedCredential(organizationId: string): Promise<SealedOrganizationCredential | null> {
    const row = await this.prisma.providerConnection.findFirst({ where: { organizationId, ...this.key } });
    if (!row || row.revokedAt || !row.secretSealed || !row.sealVersion || !row.keyRef || row.credentialKind !== this.spec.credentialKind) return null;
    return { sealVersion: row.sealVersion, keyRef: row.keyRef, sealed: new Uint8Array(row.secretSealed) };
  }

  /**
   * Store (or replace) the organization's credential of this kind, with an audit row, in one transaction. Health
   * is reset: the connection reads CONNECTED only after its first successful read.
   */
  async storeOrganizationGrant(organizationId: string, grant: OrganizationGoogleGrantToStore, actor: OrganizationGoogleGrantActor): Promise<{ readonly id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.providerConnection.findFirst({ where: { organizationId, ...this.key }, select: { id: true, metadata: true } });
      const metadata = {
        ...mergeableMetadata(existing?.metadata),
        ...(grant.metadata ?? {}),
        googleSubjectHash: grant.googleSubjectHash,
        grantedAt: grant.now.toISOString(),
      } as Prisma.InputJsonValue;
      const data = {
        displayName: this.spec.displayName,
        status: 'PENDING' as const,
        credentialKind: this.spec.credentialKind,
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
        : await tx.providerConnection.create({ data: { organizationId, ...this.key, ...data }, select: { id: true } });
      await new AuditRepository(this.prisma).record(
        {
          organizationId,
          userId: actor.userId,
          actorType: 'HUMAN_AGENT',
          actorName: actor.name ?? undefined,
          action: this.spec.audit.connected,
          entityType: 'provider_connection',
          entityId: row.id,
          metadata: { provider: this.spec.provider, scopes: [...grant.scopes], ...(grant.auditMetadata ?? grant.metadata ?? {}), replaced: existing !== null },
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
      where: { organizationId, ...this.key, revokedAt: null, secretSealed: { not: null } },
      data: attempt.succeeded
        ? { lastAttemptAt: attempt.at, lastSucceededAt: attempt.at, lastFailureClass: null, backoffUntil: null, status: 'CONNECTED' }
        : { lastAttemptAt: attempt.at, lastFailureClass: attempt.failureClass },
    });
    return count === 1;
  }

  /**
   * Remove Loop's copy: the sealed bytes are deleted, not flagged. Google is NOT asked to revoke -- the OAuth
   * client is shared with Workspace and the other organization grants. False when nothing was live.
   */
  async removeCredential(organizationId: string, actor: OrganizationGoogleGrantActor, at: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.providerConnection.findFirst({ where: { organizationId, ...this.key, revokedAt: null, secretSealed: { not: null } }, select: { id: true, metadata: true } });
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
          metadata: { ...mergeableMetadata(row.metadata), googleSubjectHash: null } as Prisma.InputJsonValue,
        },
      });
      await new AuditRepository(this.prisma).record(
        {
          organizationId,
          userId: actor.userId,
          actorType: 'HUMAN_AGENT',
          actorName: actor.name ?? undefined,
          action: this.spec.audit.disconnected,
          entityType: 'provider_connection',
          entityId: row.id,
          metadata: { provider: this.spec.provider, credentialDeleted: true, googleRevokeRequested: false },
        },
        tx,
      );
      return true;
    });
  }
}

/**
 * Whether a live credential of this provider is known to be held through this Google account (by its hashed
 * `sub`), or -- when Google did not report a `sub` at connect time -- was connected by this person in this
 * organization. Asked by the Workspace connection before it revokes at Google on the shared OAuth client.
 */
export async function organizationGoogleGrantHeld(
  prisma: PrismaClient,
  key: { readonly provider: string; readonly category: 'ANALYTICS' },
  holder: { readonly organizationId: string; readonly userId: string; readonly googleSubjectHash: string },
): Promise<boolean> {
  if (!('providerConnection' in prisma)) return false;
  const live = { provider: key.provider, category: key.category, revokedAt: null, secretSealed: { not: null } };
  const bySubject = await prisma.providerConnection.findFirst({
    where: { ...live, metadata: { path: ['googleSubjectHash'], equals: holder.googleSubjectHash } },
    select: { id: true },
  });
  if (bySubject) return true;
  const byPerson = await prisma.providerConnection.findFirst({
    where: { ...live, organizationId: holder.organizationId, connectedByUserId: holder.userId },
    select: { id: true, metadata: true },
  });
  return !!byPerson && typeof mergeableMetadata(byPerson.metadata).googleSubjectHash !== 'string';
}
