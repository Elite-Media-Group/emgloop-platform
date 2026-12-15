// OwnedMediaRepository -- persistence for Owned Media website reviews (2026-12-14).
//
// Every method takes the organization FIRST and resolves rows within it; a row of another organization is
// not-found (null), never forbidden. The one cross-organization read is `repositoryHeldElsewhere`, which answers only
// "is this GitHub repository or installation bound to another organization" (yes/no) for the registration guard.
//
// Proposal state changes are compare-and-set on (id, organizationId, revision, state) and write their audit row in
// the same transaction, so an approval can never outlive the edit it approved, and two clicks can never open two PRs.

import type { OwnedMediaChangeProposal, OwnedMediaReview, Prisma, PrismaClient, WebPropertySourceRepository } from '@prisma/client';
import type { OwnedMediaEdit } from '@emgloop/shared';

import { AuditRepository } from './audit.repository';

export interface OwnedMediaActor {
  readonly userId: string;
  readonly name?: string | null;
}

export type SourceRepositoryRegistration = {
  readonly owner: string;
  readonly name: string;
  readonly installationId: string;
  readonly baseBranch: string;
};

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const INSTALLATION = /^[0-9]{1,20}$/;
const BRANCH = /^(?!\/)(?!.*\.\.)(?!.*\/\/)(?!.*\.lock$)[A-Za-z0-9._\/-]{1,200}(?<!\/)$/;

/** Why a repository registration would be refused. Codes only. */
export function sourceRepositoryRegistrationProblems(r: SourceRepositoryRegistration): string[] {
  const out: string[] = [];
  if (!OWNER.test(r.owner)) out.push('OWNER_SHAPE');
  if (!REPO.test(r.name) || r.name === '.' || r.name === '..') out.push('REPOSITORY_SHAPE');
  if (!INSTALLATION.test(r.installationId)) out.push('INSTALLATION_SHAPE');
  if (!BRANCH.test(r.baseBranch) || r.baseBranch.startsWith('loop/')) out.push('BASE_BRANCH_SHAPE');
  return out;
}

function isMissingTable(err: unknown): boolean {
  return !!err && typeof err === 'object' && ['P2021', 'P2022'].includes(String((err as { code?: unknown }).code));
}

export class OwnedMediaSchemaMissing extends Error {
  constructor() {
    super('owned media tables are not migrated');
  }
}

export class OwnedMediaRepository {
  private readonly audit: AuditRepository;

  constructor(private readonly prisma: PrismaClient) {
    this.audit = new AuditRepository(prisma);
  }

  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (isMissingTable(err)) throw new OwnedMediaSchemaMissing();
      throw err;
    }
  }

  // --- Repository mappings -------------------------------------------------------------------------------------

  async sourceRepositories(organizationId: string): Promise<WebPropertySourceRepository[]> {
    return this.guard(() => this.prisma.webPropertySourceRepository.findMany({ where: { organizationId } }));
  }

  async sourceRepositoryFor(organizationId: string, webPropertyId: string): Promise<WebPropertySourceRepository | null> {
    return this.guard(() => this.prisma.webPropertySourceRepository.findFirst({ where: { organizationId, webPropertyId } }));
  }

  /** Whether another organization holds this repository or installation. The one cross-organization read; yes/no only. */
  async repositoryHeldElsewhere(organizationId: string, r: Pick<SourceRepositoryRegistration, 'owner' | 'name' | 'installationId'>): Promise<string[]> {
    return this.guard(async () => {
      const out: string[] = [];
      const repo = await this.prisma.webPropertySourceRepository.findFirst({
        where: { provider: 'github', owner: { equals: r.owner, mode: 'insensitive' }, name: { equals: r.name, mode: 'insensitive' }, NOT: { organizationId } },
        select: { id: true },
      });
      if (repo) out.push('REPOSITORY_BOUND_ELSEWHERE');
      const installation = await this.prisma.webPropertySourceRepository.findFirst({ where: { installationId: r.installationId, NOT: { organizationId } }, select: { id: true } });
      if (installation) out.push('INSTALLATION_BOUND_ELSEWHERE');
      return out;
    });
  }

  /**
   * Record (or replace) a property's repository as REGISTERED. Operator act. Replacing a mapping clears its
   * verification: a different repository is a different authority.
   */
  async registerSourceRepository(organizationId: string, webPropertyId: string, r: SourceRepositoryRegistration, actor: OwnedMediaActor | null): Promise<{ outcome: 'REGISTERED' | 'UNCHANGED'; id: string } | { outcome: 'REFUSED'; problems: string[] }> {
    const problems = sourceRepositoryRegistrationProblems(r);
    if (problems.length) return { outcome: 'REFUSED', problems };
    return this.guard(async () => {
      const property = await this.prisma.webProperty.findFirst({ where: { id: webPropertyId, organizationId }, select: { id: true } });
      if (!property) return { outcome: 'REFUSED' as const, problems: ['PROPERTY_NOT_FOUND'] };
      const held = await this.repositoryHeldElsewhere(organizationId, r);
      if (held.length) return { outcome: 'REFUSED' as const, problems: held };
      const existing = await this.prisma.webPropertySourceRepository.findFirst({ where: { organizationId, webPropertyId } });
      if (existing && existing.owner === r.owner && existing.name === r.name && existing.installationId === r.installationId && existing.baseBranch === r.baseBranch) {
        return { outcome: 'UNCHANGED' as const, id: existing.id };
      }
      return this.prisma.$transaction(async (tx) => {
        const row = existing
          ? await tx.webPropertySourceRepository.update({
              where: { id: existing.id },
              data: { ...r, state: 'REGISTERED', githubRepositoryId: null, verifiedAt: null, verifiedByUserId: null, lastFailureClass: null, registeredByUserId: actor?.userId ?? null },
            })
          : await tx.webPropertySourceRepository.create({ data: { organizationId, webPropertyId, provider: 'github', ...r, registeredByUserId: actor?.userId ?? null } });
        await this.audit.record(
          { organizationId, userId: actor?.userId ?? null, actorType: actor ? 'HUMAN_AGENT' : 'SYSTEM', actorName: actor?.name ?? 'operator workflow', action: 'owned_media.repository.registered', entityType: 'web_property_source_repository', entityId: row.id, metadata: { webPropertyId, repository: `${r.owner}/${r.name}`, baseBranch: r.baseBranch, replaced: !!existing } },
          tx,
        );
        return { outcome: 'REGISTERED' as const, id: row.id };
      });
    });
  }

  async recordVerification(organizationId: string, id: string, result: { ok: true; githubRepositoryId: string; at: Date } | { ok: false; failureClass: string; at: Date }, actor: OwnedMediaActor): Promise<boolean> {
    return this.guard(() =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.webPropertySourceRepository.findFirst({ where: { id, organizationId } });
        if (!row) return false;
        await tx.webPropertySourceRepository.update({
          where: { id: row.id },
          data: result.ok
            ? { state: 'VERIFIED', githubRepositoryId: result.githubRepositoryId, verifiedAt: result.at, verifiedByUserId: actor.userId, lastFailureClass: null }
            : { state: 'FAILED', lastFailureClass: result.failureClass },
        });
        await this.audit.record(
          { organizationId, userId: actor.userId, actorName: actor.name ?? undefined, action: result.ok ? 'owned_media.repository.verified' : 'owned_media.repository.verification_failed', entityType: 'web_property_source_repository', entityId: row.id, metadata: result.ok ? { repositoryId: result.githubRepositoryId } : { failure: result.failureClass } },
          tx,
        );
        return true;
      }),
    );
  }

  // --- Reviews -------------------------------------------------------------------------------------------------

  async recordReview(organizationId: string, data: Omit<Prisma.OwnedMediaReviewUncheckedCreateInput, 'organizationId' | 'id' | 'createdAt'>, actor: OwnedMediaActor): Promise<OwnedMediaReview> {
    return this.guard(() =>
      this.prisma.$transaction(async (tx) => {
        const property = await tx.webProperty.findFirst({ where: { id: data.webPropertyId, organizationId }, select: { id: true } });
        if (!property) throw new Error('property not in organization');
        const review = await tx.ownedMediaReview.create({ data: { ...data, organizationId } });
        await this.audit.record(
          { organizationId, userId: actor.userId, actorName: actor.name ?? undefined, action: 'owned_media.review.recorded', entityType: 'owned_media_review', entityId: review.id, metadata: { webPropertyId: data.webPropertyId, state: data.state, outcome: data.outcomeCode ?? null, aiInvocationId: data.aiInvocationId ?? null } },
          tx,
        );
        return review;
      }),
    );
  }

  async latestReviews(organizationId: string): Promise<Map<string, OwnedMediaReview>> {
    return this.guard(async () => {
      const rows = await this.prisma.ownedMediaReview.findMany({ where: { organizationId, state: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, take: 200 });
      const out = new Map<string, OwnedMediaReview>();
      for (const r of rows) if (!out.has(r.webPropertyId)) out.set(r.webPropertyId, r);
      return out;
    });
  }

  async reviewsFor(organizationId: string, webPropertyId: string, take = 10): Promise<OwnedMediaReview[]> {
    return this.guard(() => this.prisma.ownedMediaReview.findMany({ where: { organizationId, webPropertyId }, orderBy: { createdAt: 'desc' }, take }));
  }

  async review(organizationId: string, id: string): Promise<OwnedMediaReview | null> {
    return this.guard(() => this.prisma.ownedMediaReview.findFirst({ where: { id, organizationId } }));
  }

  // --- Proposals -----------------------------------------------------------------------------------------------

  async proposalsFor(organizationId: string, webPropertyId: string): Promise<OwnedMediaChangeProposal[]> {
    return this.guard(() => this.prisma.ownedMediaChangeProposal.findMany({ where: { organizationId, webPropertyId }, orderBy: { createdAt: 'desc' }, take: 50 }));
  }

  async proposal(organizationId: string, id: string): Promise<OwnedMediaChangeProposal | null> {
    return this.guard(() => this.prisma.ownedMediaChangeProposal.findFirst({ where: { id, organizationId } }));
  }

  async createProposal(
    organizationId: string,
    data: { webPropertyId: string; reviewId: string; recommendationId: string; title: string; body: string; edits: readonly OwnedMediaEdit[]; repositoryOwner: string; repositoryName: string; githubRepositoryId: string; baseBranch: string; baseSha: string; changeHash: string },
    actor: OwnedMediaActor,
  ): Promise<OwnedMediaChangeProposal> {
    return this.guard(() =>
      this.prisma.$transaction(async (tx) => {
        const review = await tx.ownedMediaReview.findFirst({ where: { id: data.reviewId, organizationId, webPropertyId: data.webPropertyId }, select: { id: true } });
        if (!review) throw new Error('review not in organization');
        const row = await tx.ownedMediaChangeProposal.create({ data: { ...data, edits: data.edits as unknown as Prisma.InputJsonValue, organizationId, createdByUserId: actor.userId } });
        await this.audit.record({ organizationId, userId: actor.userId, actorName: actor.name ?? undefined, action: 'owned_media.proposal.created', entityType: 'owned_media_change_proposal', entityId: row.id, metadata: { reviewId: data.reviewId, recommendationId: data.recommendationId, changeHash: data.changeHash, baseSha: data.baseSha } }, tx);
        return row;
      }),
    );
  }

  /** A person's edit: a new revision, and any approval is cleared. Only DRAFT, APPROVED or FAILED may be edited. */
  async editProposal(organizationId: string, id: string, expectedRevision: number, change: { title: string; body: string; edits: readonly OwnedMediaEdit[]; baseSha: string; changeHash: string }, actor: OwnedMediaActor): Promise<OwnedMediaChangeProposal | null> {
    return this.guard(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.ownedMediaChangeProposal.updateMany({
          where: { id, organizationId, revision: expectedRevision, state: { in: ['DRAFT', 'APPROVED', 'FAILED'] } },
          data: { ...change, edits: change.edits as unknown as Prisma.InputJsonValue, revision: { increment: 1 }, state: 'DRAFT', approvedHash: null, approvedRevision: null, approvedByUserId: null, approvedAt: null, lastFailureClass: null, editedByUserId: actor.userId },
        });
        if (updated.count !== 1) return null;
        await this.audit.record({ organizationId, userId: actor.userId, actorName: actor.name ?? undefined, action: 'owned_media.proposal.edited', entityType: 'owned_media_change_proposal', entityId: id, metadata: { fromRevision: expectedRevision, changeHash: change.changeHash, baseSha: change.baseSha, approvalCleared: true } }, tx);
        return tx.ownedMediaChangeProposal.findFirst({ where: { id, organizationId } });
      }),
    );
  }

  /** Approve exactly `hash` at `revision`. Refused (null) when the proposal moved on since the person looked. */
  async approveProposal(organizationId: string, id: string, revision: number, hash: string, actor: OwnedMediaActor, at: Date): Promise<boolean> {
    return this.guard(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.ownedMediaChangeProposal.updateMany({
          where: { id, organizationId, revision, changeHash: hash, state: { in: ['DRAFT', 'FAILED'] } },
          data: { state: 'APPROVED', approvedHash: hash, approvedRevision: revision, approvedByUserId: actor.userId, approvedAt: at, lastFailureClass: null },
        });
        if (updated.count !== 1) return false;
        await this.audit.record({ organizationId, userId: actor.userId, actorName: actor.name ?? undefined, action: 'owned_media.proposal.approved', entityType: 'owned_media_change_proposal', entityId: id, metadata: { revision, changeHash: hash } }, tx);
        return true;
      }),
    );
  }

  /** Clear an approval that no longer holds (the base moved, the mapping changed). */
  async invalidateApproval(organizationId: string, id: string, reason: string, actor: OwnedMediaActor): Promise<void> {
    await this.guard(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.ownedMediaChangeProposal.updateMany({
          where: { id, organizationId, state: 'APPROVED' },
          data: { state: 'DRAFT', approvedHash: null, approvedRevision: null, approvedByUserId: null, approvedAt: null, lastFailureClass: reason },
        });
        if (updated.count === 1) await this.audit.record({ organizationId, userId: actor.userId, actorName: actor.name ?? undefined, action: 'owned_media.proposal.approval_invalidated', entityType: 'owned_media_change_proposal', entityId: id, metadata: { reason } }, tx);
      }),
    );
  }

  /** Claim the approved proposal for opening: APPROVED -> OPENING, once. A second click finds nothing to claim. */
  async claimForOpening(organizationId: string, id: string, revision: number, hash: string, actor: OwnedMediaActor, branchName: string): Promise<boolean> {
    return this.guard(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.ownedMediaChangeProposal.updateMany({
          where: { id, organizationId, state: 'APPROVED', revision, approvedRevision: revision, approvedHash: hash, changeHash: hash },
          data: { state: 'OPENING', branchName },
        });
        if (updated.count !== 1) return false;
        await this.audit.record({ organizationId, userId: actor.userId, actorName: actor.name ?? undefined, action: 'owned_media.proposal.opening', entityType: 'owned_media_change_proposal', entityId: id, metadata: { revision, changeHash: hash, branchName } }, tx);
        return true;
      }),
    );
  }

  async recordOpened(organizationId: string, id: string, result: { ok: true; number: number; url: string; commitSha: string } | { ok: false; failureClass: string }, actor: OwnedMediaActor): Promise<void> {
    await this.guard(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.ownedMediaChangeProposal.updateMany({
          where: { id, organizationId, state: 'OPENING' },
          data: result.ok
            ? { state: 'PR_OPENED', pullRequestNumber: result.number, pullRequestUrl: result.url, lastFailureClass: null }
            : { state: 'FAILED', lastFailureClass: result.failureClass, approvedHash: null, approvedRevision: null, approvedByUserId: null, approvedAt: null },
        });
        if (updated.count !== 1) return;
        await this.audit.record({ organizationId, userId: actor.userId, actorName: actor.name ?? undefined, action: result.ok ? 'owned_media.proposal.pr_opened' : 'owned_media.proposal.pr_failed', entityType: 'owned_media_change_proposal', entityId: id, metadata: result.ok ? { pullRequest: result.number, url: result.url, commitSha: result.commitSha, draft: true } : { failure: result.failureClass } }, tx);
      }),
    );
  }

  /** The audit trail of one proposal, newest first. */
  async proposalAudit(organizationId: string, id: string): Promise<{ action: string; createdAt: Date; userId: string | null; metadata: unknown }[]> {
    return this.prisma.auditLog.findMany({ where: { organizationId, entityType: 'owned_media_change_proposal', entityId: id }, orderBy: { createdAt: 'desc' }, take: 30, select: { action: true, createdAt: true, userId: true, metadata: true } });
  }
}
