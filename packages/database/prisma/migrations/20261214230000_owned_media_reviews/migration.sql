-- Owned Media website reviews (2026-12-14).
--
--   web_property_source_repositories  the ONE GitHub repository a registered property's source lives in. Recorded by
--                                     the operator workflow, verified live in-app. A repository belongs to one property.
--   owned_media_reviews               one AI review per request: evidence REFERENCES, windows and gaps, the validated
--                                     answer and its AI invocation. No GA4 values, no repository content.
--   owned_media_change_proposals      editable, approvable changes; approval binds the exact change by hash.
--
-- Creates empty tables only. It inserts nothing and changes no existing table.

-- CreateTable
CREATE TABLE "web_property_source_repositories" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "webPropertyId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'github',
    "owner" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "githubRepositoryId" TEXT,
    "baseBranch" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'REGISTERED',
    "lastFailureClass" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifiedByUserId" TEXT,
    "registeredByUserId" TEXT,
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "web_property_source_repositories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owned_media_reviews" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "webPropertyId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "outcomeCode" TEXT,
    "requestedByUserId" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "gaps" JSONB NOT NULL DEFAULT '[]',
    "sourcePin" JSONB,
    "answer" JSONB,
    "aiInvocationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "owned_media_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owned_media_change_proposals" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "webPropertyId" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "recommendationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "edits" JSONB NOT NULL,
    "repositoryOwner" TEXT NOT NULL,
    "repositoryName" TEXT NOT NULL,
    "githubRepositoryId" TEXT NOT NULL,
    "baseBranch" TEXT NOT NULL,
    "baseSha" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "changeHash" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "approvedHash" TEXT,
    "approvedRevision" INTEGER,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "branchName" TEXT,
    "pullRequestNumber" INTEGER,
    "pullRequestUrl" TEXT,
    "lastFailureClass" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "editedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "owned_media_change_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "web_property_source_repositories_webPropertyId_key" ON "web_property_source_repositories"("webPropertyId");

-- CreateIndex
CREATE INDEX "web_property_source_repositories_organizationId_idx" ON "web_property_source_repositories"("organizationId");

-- CreateIndex
CREATE INDEX "web_property_source_repositories_installationId_idx" ON "web_property_source_repositories"("installationId");

-- CreateIndex
CREATE UNIQUE INDEX "web_property_source_repositories_webPropertyId_organization_key" ON "web_property_source_repositories"("webPropertyId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "web_property_source_repositories_provider_owner_name_key" ON "web_property_source_repositories"("provider", "owner", "name");

-- CreateIndex
CREATE INDEX "owned_media_reviews_organizationId_webPropertyId_createdAt_idx" ON "owned_media_reviews"("organizationId", "webPropertyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "owned_media_reviews_id_organizationId_key" ON "owned_media_reviews"("id", "organizationId");

-- CreateIndex
CREATE INDEX "owned_media_change_proposals_organizationId_webPropertyId_c_idx" ON "owned_media_change_proposals"("organizationId", "webPropertyId", "createdAt");

-- CreateIndex
CREATE INDEX "owned_media_change_proposals_reviewId_idx" ON "owned_media_change_proposals"("reviewId");

-- AddForeignKey
ALTER TABLE "web_property_source_repositories" ADD CONSTRAINT "web_property_source_repositories_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_property_source_repositories" ADD CONSTRAINT "web_property_source_repositories_webPropertyId_organizatio_fkey" FOREIGN KEY ("webPropertyId", "organizationId") REFERENCES "web_properties"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_media_reviews" ADD CONSTRAINT "owned_media_reviews_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_media_reviews" ADD CONSTRAINT "owned_media_reviews_webPropertyId_organizationId_fkey" FOREIGN KEY ("webPropertyId", "organizationId") REFERENCES "web_properties"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_media_change_proposals" ADD CONSTRAINT "owned_media_change_proposals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_media_change_proposals" ADD CONSTRAINT "owned_media_change_proposals_webPropertyId_organizationId_fkey" FOREIGN KEY ("webPropertyId", "organizationId") REFERENCES "web_properties"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owned_media_change_proposals" ADD CONSTRAINT "owned_media_change_proposals_reviewId_organizationId_fkey" FOREIGN KEY ("reviewId", "organizationId") REFERENCES "owned_media_reviews"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;


-- States are closed sets.
ALTER TABLE "web_property_source_repositories"
  ADD CONSTRAINT "web_property_source_repositories_state_check" CHECK ("state" IN ('REGISTERED', 'VERIFIED', 'FAILED')),
  ADD CONSTRAINT "web_property_source_repositories_provider_check" CHECK ("provider" = 'github'),
  ADD CONSTRAINT "web_property_source_repositories_verified_check" CHECK ("state" <> 'VERIFIED' OR ("githubRepositoryId" IS NOT NULL AND "verifiedAt" IS NOT NULL));
ALTER TABLE "owned_media_reviews"
  ADD CONSTRAINT "owned_media_reviews_state_check" CHECK ("state" IN ('COMPLETED', 'NOT_PRODUCED'));
ALTER TABLE "owned_media_change_proposals"
  ADD CONSTRAINT "owned_media_change_proposals_state_check" CHECK ("state" IN ('DRAFT', 'APPROVED', 'OPENING', 'PR_OPENED', 'FAILED')),
  ADD CONSTRAINT "owned_media_change_proposals_approval_check" CHECK ("state" NOT IN ('APPROVED', 'OPENING', 'PR_OPENED') OR ("approvedHash" IS NOT NULL AND "approvedRevision" IS NOT NULL AND "approvedByUserId" IS NOT NULL));
