import "server-only";
import nodemailer from "nodemailer";

export type MailConfig = {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from: string;
  /** Environment variables still missing when not configured (never includes secrets). */
  missing: string[];
};

export type MailDeliveryStatus = "SENT" | "SKIPPED" | "FAILED";

export type MailResult = {
  status: MailDeliveryStatus;
  error: string | null;
  messageId: string | null;
};

export function getMailConfig(): MailConfig {
  const host = (process.env.SMTP_HOST ?? "").trim();
  const portRaw = Number(process.env.SMTP_PORT ?? "587");
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 587;
  const secure = (process.env.SMTP_SECURE ?? "").trim().toLowerCase() === "true" || port === 465;
  const user = (process.env.SMTP_USER ?? "").trim();
  const from = (process.env.MAIL_FROM ?? user).trim();

  const missing: string[] = [];
  if (!host) missing.push("SMTP_HOST");
  if (!from) missing.push("MAIL_FROM");
  if (user && !process.env.SMTP_PASS) missing.push("SMTP_PASS");

  return {
    configured: missing.length === 0,
    host,
    port,
    secure,
    user,
    from,
    missing,
  };
}

export function isMailConfigured(): boolean {
  return getMailConfig().configured;
}

export function appUrl(pathname = ""): string {
  const base = (process.env.APP_URL ?? "http://localhost:3001").replace(/\/+$/, "");
  if (!pathname) return base;
  return `${base}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

export async function sendMail(options: {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
}): Promise<MailResult> {
  const config = getMailConfig();
  if (!config.configured) {
    return { status: "SKIPPED", error: "Email not configured", messageId: null };
  }

  const recipients = (Array.isArray(options.to) ? options.to : [options.to]).filter(Boolean);
  if (recipients.length === 0) {
    return { status: "SKIPPED", error: "No recipients", messageId: null };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.user ? { user: config.user, pass: process.env.SMTP_PASS ?? "" } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    const info = await transporter.sendMail({
      from: config.from,
      to: recipients.join(", "),
      subject: options.subject,
      text: options.text,
      html: options.html,
    });
    return { status: "SENT", error: null, messageId: info.messageId ?? null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[mail] send failed:", message);
    return { status: "FAILED", error: message, messageId: null };
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Plain-text digest rendered with a minimal HTML wrapper for email clients. */
export function textToHtml(text: string, preheader?: string): string {
  const body = escapeHtml(text).replace(/\n/g, "<br />");
  const pre = preheader ? `<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preheader)}</div>` : "";
  return `<!doctype html><html><body style="margin:0;padding:20px;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a">${pre}<div style="max-width:760px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;font-size:14px;line-height:1.55">${body}</div></body></html>`;
}
