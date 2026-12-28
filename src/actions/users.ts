"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser, requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdOptionalString, fdString, isOneOf, isValidEmail } from "@/lib/form";
import { getMailConfig, sendMail } from "@/lib/mail";
import {
  PASSWORD_RESET_TTL_MINUTES,
  buildPasswordResetUrl,
  issuePasswordResetToken,
} from "@/lib/password-reset";
import { canApproveRoleChanges } from "@/lib/rbac";
import { ROLES, ROLE_LABELS, TEXT_SIZES, type RoleKey } from "@/lib/constants";

const MIN_PASSWORD = 8;

export async function createUserAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requirePermission("users.manage");
    const name = fdString(fd, "name");
    if (name.length < 2) throw new ActionError("Enter the user's full name.");
    const email = fdString(fd, "email").toLowerCase();
    if (!isValidEmail(email)) throw new ActionError("Enter a valid email address.");
    const role = fdString(fd, "role");
    if (!isOneOf(role, ROLES)) throw new ActionError("Choose a valid role.");
    const password = String(fd.get("password") ?? "");
    if (password.length < MIN_PASSWORD) {
      throw new ActionError(`Password must be at least ${MIN_PASSWORD} characters.`);
    }
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ActionError("A user with this email already exists.");

    const created = await prisma.user.create({
      data: {
        name,
        email,
        role: role as Role,
        department: fdOptionalString(fd, "department"),
        passwordHash: await bcrypt.hash(password, 10),
        active: true,
      },
    });
    await logAudit({
      userId: actor.id,
      action: "USER_CREATED",
      tableName: "users",
      recordId: created.id,
      summary: `User account created for ${name} (${ROLE_LABELS[role]})`,
    });
    revalidatePath("/", "layout");
    return {
      message: `${name} can now sign in with ${email}.`,
      data: { id: created.id },
    };
  });
}

export async function updateUserAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requirePermission("users.manage");
    const id = fdString(fd, "id");
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) throw new ActionError("User not found.");

    const name = fdString(fd, "name");
    if (name.length < 2) throw new ActionError("Enter the user's full name.");
    const role = fdString(fd, "role");
    if (!isOneOf(role, ROLES)) throw new ActionError("Choose a valid role.");
    const active = fdString(fd, "active") === "true";
    const newPassword = String(fd.get("newPassword") ?? "");
    if (newPassword && newPassword.length < MIN_PASSWORD) {
      throw new ActionError(`New password must be at least ${MIN_PASSWORD} characters.`);
    }

    if (id === actor.id && (!active || role !== actor.role)) {
      throw new ActionError("You cannot deactivate or change the role of your own account.");
    }

    const losesAdmin = target.role === "SYSTEM_ADMIN" && target.active && (role !== "SYSTEM_ADMIN" || !active);
    if (losesAdmin) {
      const otherAdmins = await prisma.user.count({
        where: { role: "SYSTEM_ADMIN", active: true, id: { not: id } },
      });
      if (otherAdmins === 0) throw new ActionError("At least one active System Admin is required.");
    }

    const changes: string[] = [];
    if (target.role !== role) changes.push(`role ${ROLE_LABELS[target.role]} → ${ROLE_LABELS[role]}`);
    if (target.active !== active) changes.push(active ? "reactivated" : "deactivated");
    if (target.name !== name) changes.push("name updated");
    if (newPassword) changes.push("password reset");

    await prisma.user.update({
      where: { id },
      data: {
        name,
        role: role as Role,
        department: fdOptionalString(fd, "department"),
        active,
        ...(newPassword ? { passwordHash: await bcrypt.hash(newPassword, 10) } : {}),
      },
    });
    if (newPassword || !active) {
      await prisma.passwordResetToken.updateMany({
        where: { userId: id, usedAt: null },
        data: { usedAt: new Date() },
      });
    }
    await logAudit({
      userId: actor.id,
      action: "USER_UPDATED",
      tableName: "users",
      recordId: id,
      summary: `${name} updated${changes.length ? `: ${changes.join("; ")}` : ""}`,
    });
    revalidatePath("/", "layout");
    return { message: `${name} updated.`, data: { id } };
  });
}

export async function changeOwnPasswordAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser();
    const currentPassword = String(fd.get("currentPassword") ?? "");
    const newPassword = String(fd.get("newPassword") ?? "");
    const confirmPassword = String(fd.get("confirmPassword") ?? "");
    if (newPassword.length < MIN_PASSWORD) {
      throw new ActionError(`New password must be at least ${MIN_PASSWORD} characters.`);
    }
    if (newPassword !== confirmPassword) throw new ActionError("New password and confirmation do not match.");

    const record = await prisma.user.findUnique({ where: { id: user.id } });
    if (!record) throw new ActionError("User not found.");
    const valid = await bcrypt.compare(currentPassword, record.passwordHash);
    if (!valid) throw new ActionError("Your current password is incorrect.");

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await bcrypt.hash(newPassword, 10) },
      }),
      prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      }),
    ]);
    await logAudit({
      userId: user.id,
      action: "PASSWORD_CHANGED",
      tableName: "users",
      recordId: user.id,
      summary: `${user.name} changed their password`,
    });
    return { message: "Password updated." };
  });
}

export async function updateOwnProfileAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionUser();
    const record = await prisma.user.findUnique({ where: { id: actor.id } });
    if (!record) throw new ActionError("User not found.");

    const name = fdString(fd, "name");
    if (name.length < 2) throw new ActionError("Enter your full name.");
    if (name.length > 120) throw new ActionError("Name is too long (120 characters max).");

    const email = fdString(fd, "email").toLowerCase();
    if (!isValidEmail(email)) throw new ActionError("Enter a valid email address.");
    const emailChanged = email !== record.email;
    if (emailChanged) {
      const currentPassword = String(fd.get("currentPassword") ?? "");
      if (!currentPassword) {
        throw new ActionError("Enter your current password to change your sign-in email address.");
      }
      const validPassword = await bcrypt.compare(currentPassword, record.passwordHash);
      if (!validPassword) throw new ActionError("Your current password is incorrect.");
      const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (taken && taken.id !== actor.id) throw new ActionError("Another account already uses this email address.");
    }

    const jobTitle = fdOptionalString(fd, "jobTitle");
    if (jobTitle && jobTitle.length > 120) throw new ActionError("Job title is too long (120 characters max).");
    const department = fdOptionalString(fd, "department");
    if (department && department.length > 120) throw new ActionError("Department is too long (120 characters max).");

    const textSize = fdString(fd, "textSize");
    if (!isOneOf(textSize, TEXT_SIZES)) throw new ActionError("Choose a valid text size.");

    const changes: string[] = [];
    if (record.name !== name) changes.push("name");
    if (record.email !== email) changes.push("email");
    if ((record.jobTitle ?? null) !== jobTitle) changes.push("job title");
    if ((record.department ?? null) !== department) changes.push("department");
    if (record.textSize !== textSize) changes.push(`text size ${textSize}`);
    if (changes.length === 0) return { message: "No profile changes to save." };

    await prisma.user.update({
      where: { id: actor.id },
      data: { name, email, jobTitle, department, textSize },
    });
    await logAudit({
      userId: actor.id,
      action: "PROFILE_UPDATED",
      tableName: "users",
      recordId: actor.id,
      summary: `${actor.name} updated profile (${changes.join(", ")})`,
    });

    if (emailChanged && getMailConfig().configured) {
      const changedAt = new Date().toISOString();
      const oldNotice = await sendMail({
        to: record.email,
        subject: "[VesselPortal] Your sign-in email was changed",
        text: [
          `Hello ${record.name},`,
          "",
          "The sign-in email address for your Vessel Portal account was changed.",
          `Previous email: ${record.email}`,
          `New email: ${email}`,
          `Time: ${changedAt}`,
          "",
          "If you did not make this change, contact your System Admin immediately.",
        ].join("\n"),
      });
      const newNotice = await sendMail({
        to: email,
        subject: "[VesselPortal] Sign-in email updated",
        text: [
          `Hello ${name},`,
          "",
          "This email address is now the sign-in email for your Vessel Portal account.",
          `Previous email: ${record.email}`,
          `New email: ${email}`,
          `Time: ${changedAt}`,
          "",
          "Use this email address with your existing password the next time you sign in.",
        ].join("\n"),
      });
      if (oldNotice.status === "FAILED") {
        console.error("[users] email-change notice to previous address failed:", oldNotice.error);
      }
      if (newNotice.status === "FAILED") {
        console.error("[users] email-change notice to new address failed:", newNotice.error);
      }
    }

    revalidatePath("/", "layout");
    return {
      message: emailChanged
        ? "Profile updated. Use your new email address the next time you sign in."
        : "Profile updated.",
    };
  });
}

export async function requestRoleChangeAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const requestedRole = fdString(fd, "requestedRole");
    if (!isOneOf(requestedRole, ROLES)) throw new ActionError("Choose a valid role.");
    if (requestedRole === user.role) throw new ActionError("You already have that role.");
    if (canApproveRoleChanges(user.role)) {
      throw new ActionError(
        "Your role is managed directly — ask a System Admin to update it under Settings → Users & roles.",
      );
    }

    const pending = await prisma.roleChangeRequest.findFirst({
      where: { userId: user.id, status: "PENDING" },
      select: { id: true },
    });
    if (pending) throw new ActionError("You already have a role change request awaiting approval.");

    const created = await prisma.roleChangeRequest.create({
      data: {
        userId: user.id,
        requestedRole: requestedRole as Role,
        requestedById: user.id,
      },
    });
    await logAudit({
      userId: user.id,
      action: "ROLE_CHANGE_REQUESTED",
      tableName: "role_change_requests",
      recordId: created.id,
      summary: `${user.name} requested a role change to ${ROLE_LABELS[requestedRole as RoleKey]}`,
    });
    revalidatePath("/", "layout");
    return {
      message: `Role change to ${ROLE_LABELS[requestedRole as RoleKey]} requested — an Executive or System Admin will review it.`,
      data: { id: created.id },
    };
  });
}

export async function decideRoleChangeAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const actor = await requireActionUser();
    if (!canApproveRoleChanges(actor.role)) {
      throw new ActionError("Only an Executive or System Admin can approve role-change requests.");
    }
    const id = fdString(fd, "id");
    const decision = fdString(fd, "decision");
    if (decision !== "APPROVE" && decision !== "REJECT") throw new ActionError("Choose approve or reject.");

    const request = await prisma.roleChangeRequest.findUnique({
      where: { id },
      include: { user: { select: { id: true, name: true, role: true } } },
    });
    if (!request) throw new ActionError("Role change request not found.");
    if (request.status !== "PENDING") throw new ActionError("This request has already been decided.");
    if (request.userId === actor.id) throw new ActionError("You cannot decide your own role change request.");

    const approve = decision === "APPROVE";
    if (approve && request.requestedRole === "SYSTEM_ADMIN" && actor.role !== "SYSTEM_ADMIN") {
      throw new ActionError("Only a System Admin can approve a change to the System Admin role.");
    }

    const targetLabel = ROLE_LABELS[request.requestedRole as RoleKey] ?? request.requestedRole;
    const previousLabel = ROLE_LABELS[request.user.role as RoleKey] ?? request.user.role;
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.roleChangeRequest.update({
        where: { id },
        data: {
          status: approve ? "APPROVED" : "REJECTED",
          approvedById: actor.id,
          approvedAt: now,
        },
      });
      if (approve) {
        await tx.user.update({
          where: { id: request.userId },
          data: { role: request.requestedRole },
        });
      }
    });

    await logAudit({
      userId: actor.id,
      action: approve ? "ROLE_CHANGE_APPROVED" : "ROLE_CHANGE_REJECTED",
      tableName: "role_change_requests",
      recordId: id,
      summary: approve
        ? `${request.user.name}: role changed ${previousLabel} → ${targetLabel} (request approved)`
        : `${request.user.name}: request for ${targetLabel} rejected`,
    });
    revalidatePath("/", "layout");
    return {
      message: approve
        ? `${request.user.name} is now ${targetLabel}. Their guide and permissions update immediately.`
        : `Role change request from ${request.user.name} rejected.`,
      data: { id },
    };
  });
}

export async function cancelRoleChangeRequestAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const id = fdString(fd, "id");
    const request = await prisma.roleChangeRequest.findUnique({
      where: { id },
      select: { id: true, userId: true, status: true, requestedRole: true },
    });
    if (!request || request.userId !== user.id) throw new ActionError("Role change request not found.");
    if (request.status !== "PENDING") throw new ActionError("Only a pending request can be withdrawn.");

    await prisma.roleChangeRequest.delete({ where: { id } });
    await logAudit({
      userId: user.id,
      action: "ROLE_CHANGE_CANCELLED",
      tableName: "role_change_requests",
      recordId: id,
      summary: `${user.name} withdrew their request for ${ROLE_LABELS[request.requestedRole as RoleKey] ?? request.requestedRole}`,
    });
    revalidatePath("/", "layout");
    return { message: "Role change request withdrawn.", data: { id } };
  });
}

export async function generatePasswordResetLinkAction(
  fd: FormData,
): Promise<ActionResult<{ url: string; expiresAt: string }>> {
  return runAction(async () => {
    const actor = await requirePermission("users.manage");
    const id = fdString(fd, "id");
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, active: true },
    });
    if (!target) throw new ActionError("User not found.");
    if (!target.active) throw new ActionError("Reactivate the user before generating a password reset link.");

    const { token, expiresAt } = await issuePasswordResetToken({
      userId: target.id,
      requestedById: actor.id,
    });
    await logAudit({
      userId: actor.id,
      action: "PASSWORD_RESET_LINK_GENERATED",
      tableName: "users",
      recordId: target.id,
      summary: `One-time password reset link generated for ${target.name} (expires in ${PASSWORD_RESET_TTL_MINUTES} minutes)`,
    });
    return {
      message: `Reset link generated for ${target.name}. Copy it and share it securely.`,
      data: { url: buildPasswordResetUrl(token), expiresAt: expiresAt.toISOString() },
    };
  });
}
