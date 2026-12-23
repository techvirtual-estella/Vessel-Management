SELECT id, "ranAt",
       ("ranAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Manila')::date AS manila_day,
       "ranAt"::date AS raw_day
FROM "DigestRun"
ORDER BY "ranAt";
