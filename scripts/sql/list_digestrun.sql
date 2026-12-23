SELECT id, "ranAt", "trigger", "matchedCount", left(body, 40) AS body_preview
FROM "DigestRun"
ORDER BY "ranAt";