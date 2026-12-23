-- Phase 2 migration: profile fields, role-change workflow, drill scheduling,
-- referential integrity, uniqueness constraints and missing FK indexes.

-- ---------------------------------------------------------------------------
-- 1. User profile fields
-- ---------------------------------------------------------------------------
ALTER TABLE "User" ADD COLUMN "jobTitle" TEXT;
ALTER TABLE "User" ADD COLUMN "textSize" TEXT NOT NULL DEFAULT 'Normal';

-- ---------------------------------------------------------------------------
-- 2. Role-change request workflow
-- ---------------------------------------------------------------------------
CREATE TYPE "RoleChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "RoleChangeRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestedRole" "Role" NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "RoleChangeStatus" NOT NULL DEFAULT 'PENDING',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "RoleChangeRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RoleChangeRequest_userId_idx" ON "RoleChangeRequest"("userId");
CREATE INDEX "RoleChangeRequest_requestedById_idx" ON "RoleChangeRequest"("requestedById");
CREATE INDEX "RoleChangeRequest_approvedById_idx" ON "RoleChangeRequest"("approvedById");
CREATE INDEX "RoleChangeRequest_status_idx" ON "RoleChangeRequest"("status");

ALTER TABLE "RoleChangeRequest"
    ADD CONSTRAINT "RoleChangeRequest_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RoleChangeRequest"
    ADD CONSTRAINT "RoleChangeRequest_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RoleChangeRequest"
    ADD CONSTRAINT "RoleChangeRequest_approvedById_fkey"
    FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. SafetyDrill.scheduledDate + backfill from completedDate + intervalDays
--    Intervals mirror DRILL_TYPE_META in src/lib/constants.ts.
-- ---------------------------------------------------------------------------
ALTER TABLE "SafetyDrill" ADD COLUMN "scheduledDate" DATE;

UPDATE "SafetyDrill"
SET "scheduledDate" = "completedDate" + (
    CASE "drillType"
        WHEN 'FIRE' THEN 30
        WHEN 'ABANDON_SHIP' THEN 30
        WHEN 'MAN_OVERBOARD' THEN 90
        WHEN 'COLLISION_GROUNDING' THEN 90
        WHEN 'ENCLOSED_SPACE' THEN 60
        WHEN 'OIL_SPILL' THEN 90
        ELSE 90
    END
);

CREATE INDEX "SafetyDrill_scheduledDate_idx" ON "SafetyDrill"("scheduledDate");

-- ---------------------------------------------------------------------------
-- 4. Vessel child relations: ON DELETE RESTRICT (was CASCADE)
--    Applies to certificates, equipment, defects, audits, drills, opexLogs.
-- ---------------------------------------------------------------------------
ALTER TABLE "Certificate" DROP CONSTRAINT "Certificate_vesselId_fkey";
ALTER TABLE "Certificate"
    ADD CONSTRAINT "Certificate_vesselId_fkey"
    FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Equipment" DROP CONSTRAINT "Equipment_vesselId_fkey";
ALTER TABLE "Equipment"
    ADD CONSTRAINT "Equipment_vesselId_fkey"
    FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DefectWorkOrder" DROP CONSTRAINT "DefectWorkOrder_vesselId_fkey";
ALTER TABLE "DefectWorkOrder"
    ADD CONSTRAINT "DefectWorkOrder_vesselId_fkey"
    FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AuditNcr" DROP CONSTRAINT "AuditNcr_vesselId_fkey";
ALTER TABLE "AuditNcr"
    ADD CONSTRAINT "AuditNcr_vesselId_fkey"
    FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SafetyDrill" DROP CONSTRAINT "SafetyDrill_vesselId_fkey";
ALTER TABLE "SafetyDrill"
    ADD CONSTRAINT "SafetyDrill_vesselId_fkey"
    FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FuelOpexLog" DROP CONSTRAINT "FuelOpexLog_vesselId_fkey";
ALTER TABLE "FuelOpexLog"
    ADD CONSTRAINT "FuelOpexLog_vesselId_fkey"
    FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 5. Unique constraints on Certificate and NcrEvidence
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX "Certificate_vesselId_docType_version_key"
    ON "Certificate"("vesselId", "docType", "version");

CREATE UNIQUE INDEX "NcrEvidence_ncrId_fileId_key"
    ON "NcrEvidence"("ncrId", "fileId");

-- ---------------------------------------------------------------------------
-- 6. DigestRun unique day key
--    ranAt is stored in UTC; the day key follows the portal timezone (Asia/Manila).
--    DEFAULT CURRENT_DATE keeps old containers inserting safely until rebuild.
-- ---------------------------------------------------------------------------
ALTER TABLE "DigestRun" ADD COLUMN "runDate" DATE;

UPDATE "DigestRun"
SET "runDate" = ("ranAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date;

ALTER TABLE "DigestRun" ALTER COLUMN "runDate" SET DEFAULT CURRENT_DATE;
ALTER TABLE "DigestRun" ALTER COLUMN "runDate" SET NOT NULL;

CREATE UNIQUE INDEX "DigestRun_runDate_key" ON "DigestRun"("runDate");

-- ---------------------------------------------------------------------------
-- 7. Missing FK indexes (11 columns)
-- ---------------------------------------------------------------------------
CREATE INDEX "AuditLog_userId_idx" ON "AuditLog"("userId");
CREATE INDEX "StoredFile_uploadedById_idx" ON "StoredFile"("uploadedById");
CREATE INDEX "DefectWorkOrder_reportedById_idx" ON "DefectWorkOrder"("reportedById");
CREATE INDEX "DefectWorkOrder_approvedById_idx" ON "DefectWorkOrder"("approvedById");
CREATE INDEX "DefectWorkOrder_equipmentId_idx" ON "DefectWorkOrder"("equipmentId");
CREATE INDEX "AuditNcr_assignedToId_idx" ON "AuditNcr"("assignedToId");
CREATE INDEX "AuditNcr_closedById_idx" ON "AuditNcr"("closedById");
CREATE INDEX "SafetyDrill_conductedById_idx" ON "SafetyDrill"("conductedById");
CREATE INDEX "FuelOpexLog_createdById_idx" ON "FuelOpexLog"("createdById");
CREATE INDEX "Certificate_fileId_idx" ON "Certificate"("fileId");
CREATE INDEX "NcrEvidence_fileId_idx" ON "NcrEvidence"("fileId");
