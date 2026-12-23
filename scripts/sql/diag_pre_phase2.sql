SELECT current_setting('TimeZone') AS session_tz, now() AS now_ts, now()::timestamp AS now_local, current_date AS cur_date;

SELECT id, "ranAt", "ranAt"::date AS ran_at_date, "trigger" FROM "DigestRun" ORDER BY "ranAt";

SELECT id, "vesselId", "drillType", "completedDate", "completedDate" + (CASE "drillType"
  WHEN 'FIRE' THEN 30
  WHEN 'ABANDON_SHIP' THEN 30
  WHEN 'MAN_OVERBOARD' THEN 90
  WHEN 'COLLISION_GROUNDING' THEN 90
  WHEN 'ENCLOSED_SPACE' THEN 60
  WHEN 'OIL_SPILL' THEN 90
  ELSE 90 END) AS next_scheduled
FROM "SafetyDrill"
ORDER BY "completedDate";

SELECT conname, conrelid::regclass AS table_name, pg_get_constraintdef(oid) AS def
FROM pg_constraint
WHERE contype = 'f' AND conrelid::regclass::text IN ('"Certificate"','"Equipment"','"DefectWorkOrder"','"AuditNcr"','"SafetyDrill"','"FuelOpexLog"')
ORDER BY table_name, conname;
