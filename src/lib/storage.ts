import "server-only";
import crypto from "node:crypto";
import path from "node:path";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { prisma } from "./prisma";
import { ActionError } from "./action-result";
import type { StoredFile } from "@prisma/client";

// ---------------------------------------------------------------------------
// Private file storage on local disk (never under public/)
// ---------------------------------------------------------------------------

export type UploadKind = "certificate" | "evidence";

const MAX_BYTES: Record<UploadKind, number> = {
  certificate: 15 * 1024 * 1024,
  evidence: 10 * 1024 * 1024,
};

function storageRoot(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR || "./storage");
}

export function uploadsRoot(): string {
  return path.join(storageRoot(), "uploads");
}

export function resolveStoragePath(storageKey: string): string {
  const root = uploadsRoot();
  const abs = path.resolve(root, storageKey);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error("Invalid storage key");
  }
  return abs;
}

function detectType(bytes: Uint8Array): { mime: string; ext: string } | null {
  const startsWith = (sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: "application/pdf", ext: ".pdf" }; // %PDF-
  if (startsWith([0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: ".jpg" };
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: ".png" };
  const isWebp =
    bytes.length > 12 &&
    startsWith([0x52, 0x49, 0x46, 0x46]) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  if (isWebp) return { mime: "image/webp", ext: ".webp" };
  return null;
}

function sanitizeOriginalName(name: string): string {
  return path.basename(name).replace(/[^\w.\- ()]/g, "_").slice(0, 150) || "file";
}

export type StoredUpload = {
  storageKey: string;
  originalName: string;
  mimeType: string;
  size: number;
};

/**
 * Validates the upload (type + size + magic bytes), writes it privately to disk.
 * Does not touch the database.
 */
export async function writeUploadToDisk(file: File, kind: UploadKind): Promise<StoredUpload> {
  const max = MAX_BYTES[kind];
  if (file.size === 0) throw new ActionError("The selected file is empty.");
  if (file.size > max) {
    throw new ActionError(
      `File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum is ${max / 1024 / 1024} MB.`,
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectType(bytes);

  if (kind === "certificate") {
    if (!detected || detected.mime !== "application/pdf") {
      throw new ActionError("Certificates must be uploaded as a PDF file.");
    }
  } else if (!detected) {
    throw new ActionError("Evidence must be a PDF, JPG, PNG or WebP file.");
  }

  const type = detected!;
  const folder = kind === "certificate" ? "certificates" : "evidence";
  const storageKey = `${folder}/${crypto.randomUUID()}${type.ext}`;
  const abs = resolveStoragePath(storageKey);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, bytes, { mode: 0o600 });

  return {
    storageKey,
    originalName: sanitizeOriginalName(file.name || `upload${type.ext}`),
    mimeType: type.mime,
    size: bytes.byteLength,
  };
}

/** Writes an upload to disk and records it in stored_files. */
export async function storeUpload(file: File, kind: UploadKind, userId: string | null): Promise<StoredFile> {
  const stored = await writeUploadToDisk(file, kind);
  return prisma.storedFile.create({
    data: {
      category: kind === "certificate" ? "CERTIFICATE" : "NCR_EVIDENCE",
      storageKey: stored.storageKey,
      originalName: stored.originalName,
      mimeType: stored.mimeType,
      size: stored.size,
      uploadedById: userId,
    },
  });
}

/** Removes a stored file's bytes from disk (used when evidence is deleted). */
export async function removeStoredBytes(storageKey: string): Promise<void> {
  try {
    await unlink(resolveStoragePath(storageKey));
  } catch {
    // already gone — nothing to do
  }
}

export async function readStoredBytes(storageKey: string): Promise<Buffer> {
  return readFile(resolveStoragePath(storageKey));
}

// ---------------------------------------------------------------------------
// Short-lived signed URLs
// ---------------------------------------------------------------------------

type SignedPayload = {
  k: string; // storage key
  n: string; // original filename
  m: string; // mime type
  e: number; // expiry (unix seconds)
};

function signingSecret(): string {
  const secret = process.env.FILE_SIGNING_SECRET;
  if (!secret) throw new Error("FILE_SIGNING_SECRET is not configured.");
  return secret;
}

function sign(body: string): string {
  return crypto.createHmac("sha256", signingSecret()).update(body).digest("base64url");
}

/** Creates a short-lived URL (/api/files/<token>) for a private file. */
export function createSignedFileUrl(
  file: Pick<StoredFile, "storageKey" | "originalName" | "mimeType">,
  ttlSeconds = 300,
): string {
  const payload: SignedPayload = {
    k: file.storageKey,
    n: file.originalName,
    m: file.mimeType,
    e: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `/api/files/${body}.${sign(body)}`;
}

/** Verifies signature + expiry of a signed file token. */
export function verifyFileToken(token: string): SignedPayload | null {
  try {
    const dot = token.lastIndexOf(".");
    if (dot <= 0) return null;
    const body = token.slice(0, dot);
    const signature = token.slice(dot + 1);
    const expected = sign(body);
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SignedPayload;
    if (!payload || typeof payload.k !== "string" || typeof payload.e !== "number") return null;
    if (payload.e < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Where the daily digest log is appended. */
export function digestLogPath(): string {
  return path.join(
    path.resolve(/*turbopackIgnore: true*/ process.env.LOG_DIR || "./logs"),
    "expiry-digest.log",
  );
}
