// Role-based access control matrix (client-safe).

import type { RoleKey } from "./constants";

export const PERMISSIONS = [
  { key: "vessels.manage", label: "Manage vessels & status" },
  { key: "certificates.manage", label: "Manage certificate vault" },
  { key: "equipment.manage", label: "Manage equipment" },
  { key: "defects.manage", label: "Manage defects & work orders" },
  { key: "defects.approve", label: "Approve / reject work orders" },
  { key: "audits.manage", label: "Manage audits & NCRs" },
  { key: "drills.manage", label: "Log safety drills" },
  { key: "opex.manage", label: "Manage fuel & OPEX entries" },
  { key: "drydock.manage", label: "Manage drydock jobs" },
  { key: "bunkering.manage", label: "Manage bunkering logs" },
  { key: "users.manage", label: "Manage users & roles" },
  { key: "settings.manage", label: "Manage settings & expiry digest" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];

const ROLE_PERMISSIONS: Record<RoleKey, Permission[]> = {
  SYSTEM_ADMIN: PERMISSIONS.map((p) => p.key),
  EXECUTIVE: ["defects.approve"],
  FLEET_MANAGER: [
    "vessels.manage",
    "certificates.manage",
    "equipment.manage",
    "defects.manage",
    "defects.approve",
    "opex.manage",
    "drydock.manage",
    "bunkering.manage",
  ],
  TECHNICAL_SUPERINTENDENT: [
    "equipment.manage",
    "defects.manage",
    "opex.manage",
    "drydock.manage",
    "bunkering.manage",
  ],
  SAFETY_COMPLIANCE: ["audits.manage", "drills.manage"],
  DOCUMENT_CONTROLLER: ["vessels.manage", "certificates.manage"],
};

export function can(role: string | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  const perms = ROLE_PERMISSIONS[role as RoleKey];
  return perms ? perms.includes(permission) : false;
}

export function permissionsForRole(role: RoleKey): Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

/**
 * Explicit approval gate for role-change requests: only Executives and
 * System Admins can approve or reject them (not gated on users.manage).
 */
export function canApproveRoleChanges(role: string | null | undefined): boolean {
  return role === "EXECUTIVE" || role === "SYSTEM_ADMIN";
}
