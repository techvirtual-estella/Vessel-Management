-- Drydock plan workflow (pre-drydock plan submit/review), job orders with
-- per-order costs, and release/archive into Drydock History.

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REVISION_REQUIRED', 'REVISED');

-- CreateEnum
CREATE TYPE "JobOrderStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- AlterTable: plan workflow + release fields
ALTER TABLE "DrydockJob"
    ADD COLUMN "planStatus" "PlanStatus" NOT NULL DEFAULT 'DRAFT',
    ADD COLUMN "submittedAt" TIMESTAMP(3),
    ADD COLUMN "submittedById" TEXT,
    ADD COLUMN "reviewedAt" TIMESTAMP(3),
    ADD COLUMN "reviewedById" TEXT,
    ADD COLUMN "reviewComments" TEXT,
    ADD COLUMN "revisionCount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "revisedAt" TIMESTAMP(3),
    ADD COLUMN "revisedById" TEXT,
    ADD COLUMN "releasedAt" TIMESTAMP(3),
    ADD COLUMN "releasedById" TEXT;

-- CreateTable
CREATE TABLE "JobOrder" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "JobOrderStatus" NOT NULL DEFAULT 'PLANNED',
    "estimatedCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "actualCost" DECIMAL(12,2),
    "notes" TEXT,
    "revisedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobOrder_pkey" PRIMARY KEY ("id")
);

-- Backfill: carry the job-level costs over into one job order per existing job
-- so totals and linked OPEX postings stay intact.
INSERT INTO "JobOrder" ("id", "jobId", "sequence", "name", "description", "status", "estimatedCost", "actualCost", "notes", "createdAt", "updatedAt")
SELECT
    'legacy-' || "id",
    "id",
    1,
    left("scope", 160),
    NULL,
    (CASE "status"
        WHEN 'COMPLETED' THEN 'COMPLETED'
        WHEN 'IN_PROGRESS' THEN 'IN_PROGRESS'
        WHEN 'CANCELLED' THEN 'CANCELLED'
        ELSE 'PLANNED'
    END)::"JobOrderStatus",
    "estimatedCost",
    "actualCost",
    'Carried over from the job-level cost when job orders were introduced.',
    now(),
    now()
FROM "DrydockJob";

-- Existing jobs were already in use: treat their plans as approved.
UPDATE "DrydockJob" SET "planStatus" = 'APPROVED';

-- Drop the manual job-level costs (now derived from job orders).
ALTER TABLE "DrydockJob"
    DROP COLUMN "estimatedCost",
    DROP COLUMN "actualCost";

-- CreateIndex
CREATE INDEX "DrydockJob_releasedAt_idx" ON "DrydockJob"("releasedAt");

-- CreateIndex
CREATE INDEX "JobOrder_jobId_sequence_idx" ON "JobOrder"("jobId", "sequence");

-- AddForeignKey
ALTER TABLE "DrydockJob" ADD CONSTRAINT "DrydockJob_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrydockJob" ADD CONSTRAINT "DrydockJob_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrydockJob" ADD CONSTRAINT "DrydockJob_revisedById_fkey" FOREIGN KEY ("revisedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrydockJob" ADD CONSTRAINT "DrydockJob_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrder" ADD CONSTRAINT "JobOrder_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "DrydockJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
