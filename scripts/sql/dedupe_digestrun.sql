-- Phase 2 pre-migration data cleanup:
-- Keep one DigestRun row dated 2026-12-22 (earliest cron run), delete the other two.
-- The 2026-12-23 row stays.
DELETE FROM "DigestRun"
WHERE "ranAt" >= '2026-12-22'::timestamp
  AND "ranAt" < '2026-12-23'::timestamp
  AND id <> 'cmxy3yf880000nw019hlz5pik';

SELECT id, "ranAt", "trigger", "matchedCount" FROM "DigestRun" ORDER BY "ranAt";