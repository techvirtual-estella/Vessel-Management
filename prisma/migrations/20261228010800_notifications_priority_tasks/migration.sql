-- CreateEnum
CREATE TYPE "PriorityLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'DONE');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('ASSIGNMENT', 'DIGEST', 'TASK', 'SYSTEM');

-- AlterTable
ALTER TABLE "AuditNcr" ADD COLUMN     "importanceOverride" "PriorityLevel",
ADD COLUMN     "urgencyOverride" "PriorityLevel";

-- AlterTable
ALTER TABLE "Certificate" ADD COLUMN     "importanceOverride" "PriorityLevel",
ADD COLUMN     "responsibleUserId" TEXT,
ADD COLUMN     "urgencyOverride" "PriorityLevel";

-- AlterTable
ALTER TABLE "DefectWorkOrder" ADD COLUMN     "assignedToId" TEXT,
ADD COLUMN     "importanceOverride" "PriorityLevel",
ADD COLUMN     "urgencyOverride" "PriorityLevel";

-- AlterTable
ALTER TABLE "DigestRun" ADD COLUMN     "emailError" TEXT,
ADD COLUMN     "emailStatus" TEXT NOT NULL DEFAULT 'SKIPPED',
ADD COLUMN     "notifiedCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "JobOrder" ADD COLUMN     "assignedToId" TEXT,
ADD COLUMN     "importanceOverride" "PriorityLevel",
ADD COLUMN     "urgencyOverride" "PriorityLevel";

-- CreateTable
CREATE TABLE "Task" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "vesselId" TEXT,
    "createdById" TEXT NOT NULL,
    "assigneeId" TEXT,
    "dueDate" DATE,
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "urgencyOverride" "PriorityLevel",
    "importanceOverride" "PriorityLevel",
    "sourceType" TEXT,
    "sourceRef" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "NotificationKind" NOT NULL DEFAULT 'ASSIGNMENT',
    "title" TEXT NOT NULL,
    "body" TEXT,
    "href" TEXT,
    "entityType" TEXT,
    "entityId" TEXT,
    "dedupeKey" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Task_assigneeId_status_idx" ON "Task"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "Task_status_idx" ON "Task"("status");

-- CreateIndex
CREATE INDEX "Task_vesselId_idx" ON "Task"("vesselId");

-- CreateIndex
CREATE INDEX "Task_createdById_idx" ON "Task"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "Task_sourceType_sourceRef_key" ON "Task"("sourceType", "sourceRef");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_createdAt_idx" ON "Notification"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "Certificate_responsibleUserId_idx" ON "Certificate"("responsibleUserId");

-- CreateIndex
CREATE INDEX "DefectWorkOrder_assignedToId_idx" ON "DefectWorkOrder"("assignedToId");

-- CreateIndex
CREATE INDEX "JobOrder_assignedToId_idx" ON "JobOrder"("assignedToId");

-- AddForeignKey
ALTER TABLE "Certificate" ADD CONSTRAINT "Certificate_responsibleUserId_fkey" FOREIGN KEY ("responsibleUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefectWorkOrder" ADD CONSTRAINT "DefectWorkOrder_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrder" ADD CONSTRAINT "JobOrder_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_vesselId_fkey" FOREIGN KEY ("vesselId") REFERENCES "Vessel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
