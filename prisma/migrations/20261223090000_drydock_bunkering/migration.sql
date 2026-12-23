-- Drydock jobs (planned vs. actual timeline for the Gantt view) and
-- bunkering logs (auto-posted to OPEX FUEL).

-- CreateEnum
CREATE TYPE "DrydockStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BunkerGrade" AS ENUM ('VLSFO', 'LSMFO', 'MGO', 'MDO', 'IFO380', 'OTHER');

-- CreateTable
CREATE TABLE "DrydockJob" (
    "id" TEXT NOT NULL,
    "jobNumber" TEXT NOT NULL,
    "vesselId" TEXT NOT NULL,
    "yard" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" "DrydockStatus" NOT NULL DEFAULT 'PLANNED',
    "plannedStartDate" DATE NOT NULL,
    "plannedEndDate" DATE NOT NULL,
    "actualStartDate" DATE,
    "actualEndDate" DATE,
    "estimatedCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "actualCost" DECIMAL(12,2),
    "opexLogId" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DrydockJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BunkerEntry" (
    "id" TEXT NOT NULL,
    "vesselId" TEXT NOT NULL,
    "bunkerDate" DATE NOT NULL,
    "port" TEXT NOT NULL,
    "grade" "BunkerGrade" NOT NULL DEFAULT 'VLSFO',
    "quantityMt" DECIMAL(10,2) NOT NULL,
    "pricePerMt" DECIMAL(12,2) NOT NULL,
    "totalCost" DECIMAL(14,2) NOT NULL,
    "supplier" TEXT,
    "reference" TEXT,
    "remarks" TEXT,
    "opexLogId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BunkerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DrydockJob_jobNumber_key" ON "DrydockJob"("jobNumber");

-- CreateIndex
CREATE UNIQUE INDEX "DrydockJob_opexLogId_key" ON "DrydockJob"("opexLogId");

-- CreateIndex
CREATE INDEX "DrydockJob_vesselId_status_idx" ON "DrydockJob"("vesselId", "status");

-- CreateIndex
CREATE INDEX "DrydockJob_status_plannedStartDate_idx" ON "DrydockJob"("status", "plannedStartDate");

-- CreateIndex
CREATE INDEX "DrydockJob_createdById_idx" ON "DrydockJob"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "BunkerEntry_opexLogId_key" ON "BunkerEntry"("opexLogId");

-- CreateIndex
CREATE INDEX "BunkerEntry_vesselId_bunkerDate_idx" ON "BunkerEntry"("vesselId", "bunkerDate");

-- CreateIndex
CREATE INDEX "BunkerEntry_bunkerDate_idx" ON "BunkerEntry"("bunkerDate");

-- CreateIndex
CREATE INDEX "BunkerEntry_createdById_idx" ON "BunkerEntry"("createdById");

-- AddForeignKey
ALTER TABLE "DrydockJob" ADD CONSTRAINT "DrydockJob_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrydockJob" ADD CONSTRAINT "DrydockJob_opexLogId_fkey" FOREIGN KEY ("opexLogId") REFERENCES "FuelOpexLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrydockJob" ADD CONSTRAINT "DrydockJob_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BunkerEntry" ADD CONSTRAINT "BunkerEntry_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BunkerEntry" ADD CONSTRAINT "BunkerEntry_opexLogId_fkey" FOREIGN KEY ("opexLogId") REFERENCES "FuelOpexLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BunkerEntry" ADD CONSTRAINT "BunkerEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
