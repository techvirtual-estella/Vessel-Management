\echo '== migrations =='
SELECT migration_name, finished_at IS NOT NULL AS applied, rolled_back_at
FROM "_prisma_migrations" ORDER BY started_at;

\echo '== User columns =='
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'User' AND column_name IN ('jobTitle','textSize')
ORDER BY column_name;

\echo '== RoleChangeRequest table =='
SELECT to_regclass('public."RoleChangeRequest"') AS role_change_table;

\echo '== SafetyDrill scheduledDate backfill =='
SELECT id, "drillType", "completedDate", "scheduledDate"
FROM "SafetyDrill" ORDER BY "completedDate";

\echo '== FK constraints =='
SELECT conname, pg_get_constraintdef(oid) AS def
FROM pg_constraint
WHERE contype = 'f' AND conname IN (
  'Certificate_vesselId_fkey','Equipment_vesselId_fkey','DefectWorkOrder_vesselId_fkey',
  'AuditNcr_vesselId_fkey','SafetyDrill_vesselId_fkey','FuelOpexLog_vesselId_fkey',
  'RoleChangeRequest_userId_fkey','RoleChangeRequest_requestedById_fkey','RoleChangeRequest_approvedById_fkey')
ORDER BY conname;

\echo '== Indexes =='
SELECT indexname, indexdef FROM pg_indexes
WHERE indexname IN (
  'Certificate_vesselId_docType_version_key','NcrEvidence_ncrId_fileId_key','DigestRun_runDate_key',
  'AuditLog_userId_idx','StoredFile_uploadedById_idx','DefectWorkOrder_reportedById_idx',
  'DefectWorkOrder_approvedById_idx','DefectWorkOrder_equipmentId_idx','AuditNcr_assignedToId_idx',
  'AuditNcr_closedById_idx','SafetyDrill_conductedById_idx','FuelOpexLog_createdById_idx',
  'Certificate_fileId_idx','NcrEvidence_fileId_idx','SafetyDrill_scheduledDate_idx')
ORDER BY indexname;

\echo '== DigestRun =='
SELECT id, "runDate", "ranAt", "trigger" FROM "DigestRun" ORDER BY "runDate";
