"use server";

import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { createSession, destroySession, getCurrentUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { isValidEmail } from "@/lib/form";
import { getMailConfig, sendMail } from "@/lib/mail";
import {
  PASSWORD_RESET_GENERIC_MESSAGE,
  PASSWORD_RESET_TTL_MINUTES,
  PASSWORD_RESET_WINDOW_MINUTES,
  allowPasswordResetRequest,
  buildPasswordResetUrl,
  getRequestIp,
  hashPasswordResetToken,
  issuePasswordResetToken,
} from "@/lib/password-reset";

export type LoginState = { error?: string };
export type PasswordResetRequestState = { message?: string; error?: string };
export type ResetPasswordState = { error?: string; success?: boolean };

export async function loginAction(_prev: LoginState | undefined, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) return { error: "Enter your email and password." };

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.active) return { error: "Invalid email or password." };

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return { error: "Invalid email or password." };

  await createSession(user.id);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await logAudit({
    userId: user.id,
    action: "LOGIN",
    tableName: "users",
    recordId: user.id,
    summary: `${user.name} signed in`,
  });

  redirect("/");
}

export async function logoutAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) {
    await logAudit({
      userId: user.id,
      action: "LOGOUT",
      tableName: "users",
      recordId: user.id,
      summary: `${user.name} signed out`,
    });
  }
  await destroySession();
  redirect("/login");
}

export async function requestPasswordResetAction(
  _prev: PasswordResetRequestState | undefined,
  formData: FormData,
): Promise<PasswordResetRequestState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!isValidEmail(email)) return { error: "Enter a valid email address." };

  try {
    const ip = await getRequestIp();
    if (!allowPasswordResetRequest(email, ip)) {
      return { message: PASSWORD_RESET_GENERIC_MESSAGE };
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, active: true },
    });
    if (!user || !user.active) return { message: PASSWORD_RESET_GENERIC_MESSAGE };

    // Self-service reset links are delivered by email. Before SMTP is configured
    // a System Admin can generate a one-time reset link from Settings instead.
    if (!getMailConfig().configured) return { message: PASSWORD_RESET_GENERIC_MESSAGE };

    const windowStart = new Date(Date.now() - PASSWORD_RESET_WINDOW_MINUTES * 60 * 1000);
    const recentRequests = await prisma.passwordResetToken.count({
      where: { userId: user.id, requestedById: null, createdAt: { gte: windowStart } },
    });
    if (recentRequests >= 3) return { message: PASSWORD_RESET_GENERIC_MESSAGE };

    const { token } = await issuePasswordResetToken({ userId: user.id });
    const url = buildPasswordResetUrl(token);
    const result = await sendMail({
      to: user.email,
      subject: "[VesselPortal] Reset your password",
      text: [
        `Hello ${user.name},`,
        "",
        "We received a request to reset your Vessel Portal password.",
        "",
        `Open this link to choose a new password (valid for ${PASSWORD_RESET_TTL_MINUTES} minutes and single use):`,
        url,
        "",
        "If you did not request this, you can ignore this email. Your current password remains unchanged.",
        "For help, contact your System Admin.",
      ].join("\n"),
    });
    await logAudit({
      userId: null,
      action: "PASSWORD_RESET_REQUESTED",
      tableName: "users",
      recordId: user.id,
      summary: `Password reset email requested for ${user.name} — delivery ${result.status.toLowerCase()}`,
    });
  } catch (error) {
    console.error("[auth] password reset request failed", error);
  }

  return { message: PASSWORD_RESET_GENERIC_MESSAGE };
}

export async function resetPasswordAction(
  _prev: ResetPasswordState | undefined,
  formData: FormData,
): Promise<ResetPasswordState> {
  const token = String(formData.get("token") ?? "").trim();
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  const invalidLink =
    "This password reset link is invalid, has already been used, or has expired. Request a new link or ask your System Admin.";

  if (!token) return { error: invalidLink };
  if (newPassword.length < 8) return { error: "New password must be at least 8 characters." };
  if (newPassword.length > 200) return { error: "New password is too long (200 characters max)." };
  if (newPassword !== confirmPassword) return { error: "New password and confirmation do not match." };

  try {
    const now = new Date();
    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashPasswordResetToken(token) },
      select: {
        id: true,
        usedAt: true,
        expiresAt: true,
        user: { select: { id: true, name: true, email: true, active: true } },
      },
    });
    if (!record || record.usedAt || record.expiresAt <= now || !record.user.active) {
      return { error: invalidLink };
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const consumed = await prisma.$transaction(async (tx) => {
      const marked = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (marked.count !== 1) return false;

      await tx.user.update({ where: { id: record.user.id }, data: { passwordHash } });
      await tx.passwordResetToken.updateMany({
        where: { userId: record.user.id, usedAt: null, id: { not: record.id } },
        data: { usedAt: now },
      });
      return true;
    });
    if (!consumed) return { error: invalidLink };

    await logAudit({
      userId: record.user.id,
      action: "PASSWORD_RESET",
      tableName: "users",
      recordId: record.user.id,
      summary: `${record.user.name} reset their password using a recovery link`,
    });

    if (getMailConfig().configured) {
      const notice = await sendMail({
        to: record.user.email,
        subject: "[VesselPortal] Your password was reset",
        text: [
          `Hello ${record.user.name},`,
          "",
          "Your Vessel Portal password was reset using a recovery link.",
          `Time: ${now.toISOString()}`,
          "",
          "If you did not make this change, contact your System Admin immediately.",
        ].join("\n"),
      });
      if (notice.status === "FAILED") {
        console.error("[auth] password reset confirmation email failed:", notice.error);
      }
    }

    return { success: true };
  } catch (error) {
    console.error("[auth] password reset failed", error);
    return { error: "Could not reset the password right now. Please try again." };
  }
}
