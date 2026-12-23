# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Vessel Management Portal - production image
# Multi-stage build: deps -> builder (next build) -> runner (next start)
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------------------------------
# 1. Install ALL dependencies (dev deps are needed for build + prisma CLI/tsx)
# ---------------------------------------------------------------------------
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# ---------------------------------------------------------------------------
# 2. Build the Next.js app
# ---------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build-time placeholders only; real values come from .env at runtime.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build?schema=public" \
    AUTH_SECRET="build-time-placeholder-not-used-at-runtime" \
    FILE_SIGNING_SECRET="build-time-placeholder-not-used-at-runtime" \
    APP_TIMEZONE="Asia/Manila" \
    SHOW_DEMO_HINTS="false"
RUN npx prisma generate && npm run build

# ---------------------------------------------------------------------------
# 3. Runtime image
# ---------------------------------------------------------------------------
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
  && mkdir -p /app/storage /app/logs \
  && chown -R nextjs:nodejs /app/.next /app/storage /app/logs

USER nextjs
EXPOSE 3000

ENTRYPOINT ["docker-entrypoint.sh"]
