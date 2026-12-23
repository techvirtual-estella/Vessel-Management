-- WBS fields for job orders: contractor, per-order planned Start/End dates,
-- and manual progress tracking (days spent, % done). WorkingDays is derived
-- from Start/End (Mon–Fri business days) and is not stored.

-- AlterTable
ALTER TABLE "JobOrder"
    ADD COLUMN "contractor" TEXT,
    ADD COLUMN "startDate" DATE,
    ADD COLUMN "endDate" DATE,
    ADD COLUMN "daysSpent" INTEGER,
    ADD COLUMN "percentDone" INTEGER NOT NULL DEFAULT 0;
