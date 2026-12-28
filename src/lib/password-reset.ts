import "server-only";
import crypto from "node:crypto";
import { headers } from "next/headers";
import { prisma } from "./prisma";
import { appUrl } from "./mail";

export const PASSWORD_RESET_TTL_MINUTES = 60;
export const PASSWORD_RESET_WINDOW_MINUTES = 15;
export const PASSWORD_RESET_GENERIC_MESSAGE =
  "If an active account matches that email address and email delivery is configured, a password reset link has been sent. Check your inbox and spam folder. The link expires in 60 minutes and can be used once. If you do not receive it, contact your System Admin.";

export function hashPasswordResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function buildPasswordResetUrl(token: string): string {
  return appUrl(`/reset-password?token=${encodeURIComponent(token)}`);
}

/**
 * Creates a new single-use reset link and revokes any earlier unused links
 * for the same user. The plain token is returned once; only its SHA-256 hash
 * is stored in the database.
 */
export async function issuePasswordResetToken({
  userId,
  requestedById = null,
}: {
  userId: string;
  requestedById?: string | null;
}): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashPasswordResetToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000);
  const pruneBefore = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.passwordResetToken.create({
      data: { userId, tokenHash, expiresAt, requestedById },
    }),
    prisma.passwordResetToken.deleteMany({
      where: { expiresAt: { lt: pruneBefore } },
    }),
  ]);

  return { token, expiresAt };
}

export async function isValidPasswordResetToken(token: string): Promise<boolean> {
  if (!token || token.length > 256) return false;
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashPasswordResetToken(token) },
    select: {
      usedAt: true,
      expiresAt: true,
      user: { select: { active: true } },
    },
  });
  return Boolean(record && !record.usedAt && record.expiresAt > new Date() && record.user.active);
}

/* -------------------------------------------------------------------------- */
/* Lightweight in-process rate limiting for public reset requests             */
/* -------------------------------------------------------------------------- */

type Bucket = { count: number; resetAt: number };

const WINDOW_MS = PASSWORD_RESET_WINDOW_MINUTES * 60 * 1000;
const MAX_PER_EMAIL = 3;
const MAX_PER_IP = 10;
const buckets = new Map<string, Bucket>();

function currentCount(key: string, now: number): number {
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.delete(key);
    return 0;
  }
  return entry.count;
}

function increment(key: string, now: number): void {
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function allowPasswordResetRequest(email: string, ip: string): boolean {
  const now = Date.now();
  if (buckets.size > 1000) {
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
  }

  const emailKey = `email:${email}`;
  const ipKey = `ip:${ip}`;
  if (currentCount(emailKey, now) >= MAX_PER_EMAIL) return false;
  if (currentCount(ipKey, now) >= MAX_PER_IP) return false;

  increment(emailKey, now);
  increment(ipKey, now);
  return true;
}

export async function getRequestIp(): Promise<string> {
  const store = await headers();
  const forwarded = store.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return store.get("x-real-ip")?.trim() || "local";
}
