-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SYSTEM_ADMIN', 'EXECUTIVE', 'FLEET_MANAGER', 'TECHNICAL_SUPERINTENDENT', 'SAFETY_COMPLIANCE', 'DOCUMENT_CONTROLLER');

-- CreateEnum
CREATE TYPE "VesselType" AS ENUM ('RORO', 'LCT', 'FAST_CRAFT', 'OTHER');

-- CreateEnum
CREATE TYPE "VesselStatus" AS ENUM ('IN_SERVICE', 'DRYDOCK', 'STANDBY', 'UNDER_REPAIR');

-- CreateEnum
CREATE TYPE "CertificateLifecycle" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "EquipmentCategory" AS ENUM ('MAIN_ENGINES', 'AUX_ENGINES', 'RAMPS', 'STEERING_GEAR', 'LSA', 'FFE', 'OTHER');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('REPORTED', 'PENDING_APPROVAL', 'IN_PROGRESS', 'CLOSED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AuditType" AS ENUM ('MARINA', 'PCG', 'INTERNAL', 'CLASS', 'P_AND_I', 'OTHER');

-- CreateEnum
CREATE TYPE "NcrStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'CLOSED');

-- CreateEnum
CREATE TYPE "DrillType" AS ENUM ('FIRE', 'ABANDON_SHIP', 'MAN_OVERBOARD', 'COLLISION_GROUNDING', 'ENCLOSED_SPACE', 'OIL_SPILL', 'OTHER');

-- CreateEnum
CREATE TYPE "OpexCategory" AS ENUM ('FUEL', 'REPAIR', 'DRYDOCK', 'CREW', 'OTHER');

-- CreateEnum
CREATE TYPE "StoredFileCategory" AS ENUM ('CERTIFICATE', 'NCR_EVIDENCE', 'OTHER');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'EXECUTIVE',
    "department" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vessel" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "imoNumber" TEXT,
    "callSign" TEXT,
    "type" "VesselType" NOT NULL DEFAULT 'RORO',
    "status" "VesselStatus" NOT NULL DEFAULT 'IN_SERVICE',
    "grossTonnage" DECIMAL(10,2),
    "mainEngineMake" TEXT,
    "mainEngineModel" TEXT,
    "auxGenerators" TEXT,
    "yearBuilt" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vessel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoredFile" (
    "id" TEXT NOT NULL,
    "category" "StoredFileCategory" NOT NULL DEFAULT 'OTHER',
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Certificate" (
    "id" TEXT NOT NULL,
    "vesselId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "certNumber" TEXT NOT NULL,
    "issueDate" DATE NOT NULL,
    "expiryDate" DATE NOT NULL,
    "lifecycle" "CertificateLifecycle" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "fileId" TEXT,
    "notes" TEXT,
    "archivedAt" TIMESTAMP(3),
    "archivedById" TEXT,
    "replacesId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Certificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipment" (
    "id" TEXT NOT NULL,
    "vesselId" TEXT NOT NULL,
    "category" "EquipmentCategory" NOT NULL DEFAULT 'OTHER',
    "name" TEXT NOT NULL,
    "model" TEXT,
    "serialNumber" TEXT,
    "runningHours" DECIMAL(10,1),
    "lastServiceDate" DATE,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DefectWorkOrder" (
    "id" TEXT NOT NULL,
    "woNumber" TEXT NOT NULL,
    "vesselId" TEXT NOT NULL,
    "equipmentId" TEXT,
    "severity" "Severity" NOT NULL DEFAULT 'MEDIUM',
    "description" TEXT NOT NULL,
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'REPORTED',
    "costEstimate" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "actualCost" DECIMAL(12,2),
    "downtimeHours" DECIMAL(8,1) NOT NULL DEFAULT 0,
    "reportedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvalComment" TEXT,
    "startedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closureNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DefectWorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditNcr" (
    "id" TEXT NOT NULL,
    "ncrNumber" TEXT NOT NULL,
    "vesselId" TEXT NOT NULL,
    "auditType" "AuditType" NOT NULL DEFAULT 'INTERNAL',
    "finding" TEXT NOT NULL,
    "severity" "Severity" NOT NULL DEFAULT 'MEDIUM',
    "assignedToId" TEXT,
    "dueDate" DATE NOT NULL,
    "status" "NcrStatus" NOT NULL DEFAULT 'OPEN',
    "rootCause" TEXT,
    "correctiveAction" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closureNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditNcr_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NcrEvidence" (
    "id" TEXT NOT NULL,
    "ncrId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "caption" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NcrEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyDrill" (
    "id" TEXT NOT NULL,
    "vesselId" TEXT NOT NULL,
    "drillType" "DrillType" NOT NULL,
    "completedDate" DATE NOT NULL,
    "conductedById" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyDrill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FuelOpexLog" (
    "id" TEXT NOT NULL,
    "vesselId" TEXT NOT NULL,
    "entryDate" DATE NOT NULL,
    "category" "OpexCategory" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "liters" DECIMAL(10,2),
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FuelOpexLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "tableName" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "DigestRun" (
    "id" TEXT NOT NULL,
    "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trigger" TEXT NOT NULL,
    "matchedCount" INTEGER NOT NULL,
    "body" TEXT NOT NULL,

    CONSTRAINT "DigestRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Vessel_imoNumber_key" ON "Vessel"("imoNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Certificate_replacesId_key" ON "Certificate"("replacesId");

-- CreateIndex
CREATE INDEX "Certificate_vesselId_lifecycle_idx" ON "Certificate"("vesselId", "lifecycle");

-- CreateIndex
CREATE INDEX "Certificate_expiryDate_idx" ON "Certificate"("expiryDate");

-- CreateIndex
CREATE INDEX "Certificate_docType_idx" ON "Certificate"("docType");

-- CreateIndex
CREATE INDEX "Equipment_vesselId_category_idx" ON "Equipment"("vesselId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "DefectWorkOrder_woNumber_key" ON "DefectWorkOrder"("woNumber");

-- CreateIndex
CREATE INDEX "DefectWorkOrder_vesselId_status_idx" ON "DefectWorkOrder"("vesselId", "status");

-- CreateIndex
CREATE INDEX "DefectWorkOrder_status_idx" ON "DefectWorkOrder"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AuditNcr_ncrNumber_key" ON "AuditNcr"("ncrNumber");

-- CreateIndex
CREATE INDEX "AuditNcr_vesselId_status_idx" ON "AuditNcr"("vesselId", "status");

-- CreateIndex
CREATE INDEX "AuditNcr_status_dueDate_idx" ON "AuditNcr"("status", "dueDate");

-- CreateIndex
CREATE INDEX "NcrEvidence_ncrId_idx" ON "NcrEvidence"("ncrId");

-- CreateIndex
CREATE INDEX "SafetyDrill_vesselId_drillType_completedDate_idx" ON "SafetyDrill"("vesselId", "drillType", "completedDate");

-- CreateIndex
CREATE INDEX "FuelOpexLog_vesselId_entryDate_idx" ON "FuelOpexLog"("vesselId", "entryDate");

-- CreateIndex
CREATE INDEX "FuelOpexLog_category_idx" ON "FuelOpexLog"("category");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_tableName_recordId_idx" ON "AuditLog"("tableName", "recordId");

-- AddForeignKey
ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Certificate" ADD CONSTRAINT "Certificate_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Certificate" ADD CONSTRAINT "Certificate_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Certificate" ADD CONSTRAINT "Certificate_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "Certificate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefectWorkOrder" ADD CONSTRAINT "DefectWorkOrder_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefectWorkOrder" ADD CONSTRAINT "DefectWorkOrder_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefectWorkOrder" ADD CONSTRAINT "DefectWorkOrder_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefectWorkOrder" ADD CONSTRAINT "DefectWorkOrder_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditNcr" ADD CONSTRAINT "AuditNcr_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditNcr" ADD CONSTRAINT "AuditNcr_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditNcr" ADD CONSTRAINT "AuditNcr_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NcrEvidence" ADD CONSTRAINT "NcrEvidence_ncrId_fkey" FOREIGN KEY ("ncrId") REFERENCES "AuditNcr"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NcrEvidence" ADD CONSTRAINT "NcrEvidence_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyDrill" ADD CONSTRAINT "SafetyDrill_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyDrill" ADD CONSTRAINT "SafetyDrill_conductedById_fkey" FOREIGN KEY ("conductedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FuelOpexLog" ADD CONSTRAINT "FuelOpexLog_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FuelOpexLog" ADD CONSTRAINT "FuelOpexLog_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
