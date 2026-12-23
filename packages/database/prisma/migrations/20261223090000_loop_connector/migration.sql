-- CreateTable
CREATE TABLE "loop_connector_grants" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "codeHash" TEXT,
    "challenge" TEXT,
    "codeExpiresAt" TIMESTAMP(3) NOT NULL,
    "accessHash" TEXT,
    "accessExpiresAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "loop_connector_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loop_connector_refresh_tokens" (
    "hash" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "loop_connector_refresh_tokens_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "loop_connector_approvals" (
    "id" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "argumentHash" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loop_connector_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loop_connector_grants_codeHash_key" ON "loop_connector_grants"("codeHash");

-- CreateIndex
CREATE UNIQUE INDEX "loop_connector_grants_accessHash_key" ON "loop_connector_grants"("accessHash");

-- CreateIndex
CREATE INDEX "loop_connector_grants_organizationId_userId_idx" ON "loop_connector_grants"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "loop_connector_refresh_tokens_grantId_idx" ON "loop_connector_refresh_tokens"("grantId");

-- CreateIndex
CREATE INDEX "loop_connector_approvals_grantId_idx" ON "loop_connector_approvals"("grantId");

-- AddForeignKey
ALTER TABLE "loop_connector_grants" ADD CONSTRAINT "loop_connector_grants_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loop_connector_grants" ADD CONSTRAINT "loop_connector_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loop_connector_refresh_tokens" ADD CONSTRAINT "loop_connector_refresh_tokens_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "loop_connector_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loop_connector_approvals" ADD CONSTRAINT "loop_connector_approvals_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "loop_connector_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

