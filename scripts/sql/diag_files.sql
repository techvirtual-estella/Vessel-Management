SELECT category, count(*) AS n FROM "StoredFile" GROUP BY category ORDER BY category;

SELECT sf.id, sf.category, sf."originalName",
       (SELECT count(*) FROM "Certificate" c WHERE c."fileId" = sf.id) AS cert_links,
       (SELECT count(*) FROM "NcrEvidence" e WHERE e."fileId" = sf.id) AS evidence_links
FROM "StoredFile" sf
ORDER BY sf.category, sf."createdAt"
LIMIT 40;

SELECT count(*) AS cert_files, count(*) FILTER (WHERE c.category <> 'CERTIFICATE') AS mismatched
FROM "Certificate" c JOIN "StoredFile" f ON f.id = c."fileId";

SELECT count(*) AS evidence_files, count(*) FILTER (WHERE f.category <> 'NCR_EVIDENCE') AS mismatched
FROM "NcrEvidence" e JOIN "StoredFile" f ON f.id = e."fileId";
