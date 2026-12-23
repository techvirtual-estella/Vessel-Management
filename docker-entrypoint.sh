#!/bin/sh
set -e

echo "[entrypoint] Applying database migrations..."
./node_modules/.bin/prisma migrate deploy

if [ "${RUN_SEED:-false}" = "true" ]; then
  echo "[entrypoint] RUN_SEED=true - checking pilot seed (idempotent - skipped when data already exists)..."
  ./node_modules/.bin/prisma db seed
else
  echo "[entrypoint] RUN_SEED is not 'true' - skipping pilot seed."
fi

echo "[entrypoint] Starting Vessel Management Portal on http://0.0.0.0:${PORT:-3000}"
exec node_modules/.bin/next start -H 0.0.0.0 -p "${PORT:-3000}"
