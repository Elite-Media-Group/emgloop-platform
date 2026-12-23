-- CreateTable
CREATE TABLE "loop_connector_throttles" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "loop_connector_throttles_pkey" PRIMARY KEY ("key","windowStart")
);

-- CreateIndex
CREATE INDEX "loop_connector_throttles_windowStart_idx" ON "loop_connector_throttles"("windowStart");

