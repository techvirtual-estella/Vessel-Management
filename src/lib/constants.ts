// Client-safe constants. These mirror the Prisma enums and hold display metadata.

export const ROLES = [
  "SYSTEM_ADMIN",
  "EXECUTIVE",
  "FLEET_MANAGER",
  "TECHNICAL_SUPERINTENDENT",
  "SAFETY_COMPLIANCE",
  "DOCUMENT_CONTROLLER",
] as const;
export type RoleKey = (typeof ROLES)[number];

export const ROLE_LABELS: Record<RoleKey, string> = {
  SYSTEM_ADMIN: "System Admin",
  EXECUTIVE: "Executive",
  FLEET_MANAGER: "Fleet Manager",
  TECHNICAL_SUPERINTENDENT: "Technical Superintendent",
  SAFETY_COMPLIANCE: "Safety / Compliance",
  DOCUMENT_CONTROLLER: "Document Controller",
};

export const ROLE_DESCRIPTIONS: Record<RoleKey, string> = {
  SYSTEM_ADMIN: "Manages user accounts, portal settings and the expiry digest. Full access to every module.",
  EXECUTIVE: "Read-only view of dashboards and all records. Approves or rejects pending work orders.",
  FLEET_MANAGER: "Oversees fleet operations: vessels, certificates, equipment, work orders, drydocking, bunkering and OPEX. Can approve work orders.",
  TECHNICAL_SUPERINTENDENT: "Manages equipment, defects, work orders, drydock jobs, bunkering and fuel/OPEX entries. Submits work orders for approval.",
  SAFETY_COMPLIANCE: "Manages audits, NCRs, corrective actions and safety drill logs.",
  DOCUMENT_CONTROLLER: "Maintains vessel profiles and the certificate vault (uploads, renewals, archiving).",
};

export const VESSEL_TYPES = ["RORO", "LCT", "FAST_CRAFT", "OTHER"] as const;
export type VesselTypeKey = (typeof VESSEL_TYPES)[number];
export const VESSEL_TYPE_LABELS: Record<VesselTypeKey, string> = {
  RORO: "RORO",
  LCT: "LCT",
  FAST_CRAFT: "Fast Craft",
  OTHER: "Other",
};

export const VESSEL_STATUSES = ["IN_SERVICE", "DRYDOCK", "STANDBY", "UNDER_REPAIR"] as const;
export type VesselStatusKey = (typeof VESSEL_STATUSES)[number];
export const VESSEL_STATUS_LABELS: Record<VesselStatusKey, string> = {
  IN_SERVICE: "In Service",
  DRYDOCK: "Drydock",
  STANDBY: "Standby",
  UNDER_REPAIR: "Under Repair",
};

export const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type SeverityKey = (typeof SEVERITIES)[number];
export const SEVERITY_LABELS: Record<SeverityKey, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
};

export const WORK_ORDER_STATUSES = [
  "REPORTED",
  "PENDING_APPROVAL",
  "IN_PROGRESS",
  "CLOSED",
  "REJECTED",
] as const;
export type WorkOrderStatusKey = (typeof WORK_ORDER_STATUSES)[number];
export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatusKey, string> = {
  REPORTED: "Reported",
  PENDING_APPROVAL: "Pending Approval",
  IN_PROGRESS: "In Progress",
  CLOSED: "Closed",
  REJECTED: "Rejected",
};

export const EQUIPMENT_CATEGORIES = [
  "MAIN_ENGINES",
  "AUX_ENGINES",
  "RAMPS",
  "STEERING_GEAR",
  "LSA",
  "FFE",
  "OTHER",
] as const;
export type EquipmentCategoryKey = (typeof EQUIPMENT_CATEGORIES)[number];
export const EQUIPMENT_CATEGORY_LABELS: Record<EquipmentCategoryKey, string> = {
  MAIN_ENGINES: "Main Engines",
  AUX_ENGINES: "Aux Engines",
  RAMPS: "Ramps & Doors",
  STEERING_GEAR: "Steering Gear",
  LSA: "Life-Saving Appliances",
  FFE: "Fire-Fighting Equipment",
  OTHER: "Other",
};

export const AUDIT_TYPES = ["MARINA", "PCG", "INTERNAL", "CLASS", "P_AND_I", "OTHER"] as const;
export type AuditTypeKey = (typeof AUDIT_TYPES)[number];
export const AUDIT_TYPE_LABELS: Record<AuditTypeKey, string> = {
  MARINA: "MARINA",
  PCG: "PCG",
  INTERNAL: "Internal",
  CLASS: "Class Society",
  P_AND_I: "P&I / Insurance",
  OTHER: "Other",
};

export const NCR_STATUSES = ["OPEN", "IN_PROGRESS", "CLOSED"] as const;
export type NcrStatusKey = (typeof NCR_STATUSES)[number];
export const NCR_STATUS_LABELS: Record<NcrStatusKey, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In Progress",
  CLOSED: "Closed",
};

export const DRILL_TYPES = [
  "FIRE",
  "ABANDON_SHIP",
  "MAN_OVERBOARD",
  "COLLISION_GROUNDING",
  "ENCLOSED_SPACE",
  "OIL_SPILL",
  "OTHER",
] as const;
export type DrillTypeKey = (typeof DRILL_TYPES)[number];
export const DRILL_TYPE_META: Record<
  DrillTypeKey,
  { label: string; shortLabel: string; intervalDays: number }
> = {
  FIRE: { label: "Fire Drill", shortLabel: "Fire", intervalDays: 30 },
  ABANDON_SHIP: { label: "Abandon Ship / Lifeboat Drill", shortLabel: "Abandon Ship", intervalDays: 30 },
  MAN_OVERBOARD: { label: "Man Overboard Drill", shortLabel: "Man Overboard", intervalDays: 90 },
  COLLISION_GROUNDING: { label: "Collision / Grounding Drill", shortLabel: "Collision / Grounding", intervalDays: 90 },
  ENCLOSED_SPACE: { label: "Enclosed Space Entry Drill", shortLabel: "Enclosed Space", intervalDays: 60 },
  OIL_SPILL: { label: "Oil Spill Response Drill", shortLabel: "Oil Spill", intervalDays: 90 },
  OTHER: { label: "Other Drill", shortLabel: "Other", intervalDays: 90 },
};

export const OPEX_CATEGORIES = ["FUEL", "REPAIR", "DRYDOCK", "CREW", "OTHER"] as const;
export type OpexCategoryKey = (typeof OPEX_CATEGORIES)[number];
export const OPEX_CATEGORY_LABELS: Record<OpexCategoryKey, string> = {
  FUEL: "Fuel",
  REPAIR: "Repair",
  DRYDOCK: "Drydock",
  CREW: "Crew",
  OTHER: "Other",
};

export const DRYDOCK_STATUSES = ["PLANNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
export type DrydockStatusKey = (typeof DRYDOCK_STATUSES)[number];
export const DRYDOCK_STATUS_LABELS: Record<DrydockStatusKey, string> = {
  PLANNED: "Planned",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

// Tailwind class strings for the Gantt bars and status badges (full strings so JIT picks them up).
export const DRYDOCK_STATUS_BAR_CLASSES: Record<DrydockStatusKey, string> = {
  PLANNED: "bg-teal-100 text-teal-900 ring-teal-400",
  IN_PROGRESS: "bg-blue-100 text-blue-900 ring-blue-400",
  COMPLETED: "bg-emerald-100 text-emerald-900 ring-emerald-400",
  CANCELLED: "bg-slate-100 text-slate-500 ring-slate-300",
};

export const DRYDOCK_STATUS_SOLID_CLASSES: Record<DrydockStatusKey, string> = {
  PLANNED: "bg-teal-500",
  IN_PROGRESS: "bg-blue-500",
  COMPLETED: "bg-emerald-500",
  CANCELLED: "bg-slate-400",
};

/** Pre-drydock plan review workflow: DRAFT → SUBMITTED → APPROVED | REVISION_REQUIRED → REVISED → SUBMITTED … */
export const PLAN_STATUSES = ["DRAFT", "SUBMITTED", "APPROVED", "REVISION_REQUIRED", "REVISED"] as const;
export type PlanStatusKey = (typeof PLAN_STATUSES)[number];
export const PLAN_STATUS_LABELS: Record<PlanStatusKey, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  REVISION_REQUIRED: "Revision required",
  REVISED: "Revised",
};

/** Job orders: planned repair work items under a drydock job, sequenced by repair order. */
export const JOB_ORDER_STATUSES = ["PLANNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
export type JobOrderStatusKey = (typeof JOB_ORDER_STATUSES)[number];
export const JOB_ORDER_STATUS_LABELS: Record<JobOrderStatusKey, string> = {
  PLANNED: "Planned",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const BUNKER_GRADES = ["VLSFO", "LSMFO", "MGO", "MDO", "IFO380", "OTHER"] as const;
export type BunkerGradeKey = (typeof BUNKER_GRADES)[number];
export const BUNKER_GRADE_META: Record<
  BunkerGradeKey,
  { label: string; shortLabel: string; litersPerMt: number }
> = {
  VLSFO: { label: "VLSFO — Very Low Sulphur Fuel Oil", shortLabel: "VLSFO", litersPerMt: 1010 },
  LSMFO: { label: "LSMFO — Low Sulphur Marine Fuel Oil", shortLabel: "LSMFO", litersPerMt: 1009 },
  MGO: { label: "MGO — Marine Gas Oil", shortLabel: "MGO", litersPerMt: 1176 },
  MDO: { label: "MDO — Marine Diesel Oil", shortLabel: "MDO", litersPerMt: 1149 },
  IFO380: { label: "IFO 380 — Intermediate Fuel Oil", shortLabel: "IFO380", litersPerMt: 1009 },
  OTHER: { label: "Other", shortLabel: "Other", litersPerMt: 1000 },
};
export const BUNKER_GRADE_LABELS: Record<BunkerGradeKey, string> = {
  VLSFO: BUNKER_GRADE_META.VLSFO.label,
  LSMFO: BUNKER_GRADE_META.LSMFO.label,
  MGO: BUNKER_GRADE_META.MGO.label,
  MDO: BUNKER_GRADE_META.MDO.label,
  IFO380: BUNKER_GRADE_META.IFO380.label,
  OTHER: BUNKER_GRADE_META.OTHER.label,
};

/** Estimated liters per metric ton for each grade — used when a bunker entry posts to OPEX FUEL. */
export function bunkerMetersToLiters(quantityMt: number, grade: BunkerGradeKey): number {
  const factor = BUNKER_GRADE_META[grade]?.litersPerMt ?? 1000;
  return Math.round(quantityMt * factor * 100) / 100;
}

export const CERT_DOC_TYPES = [
  "Certificate of Public Convenience",
  "Coastwise License",
  "Passenger Ship Safety Certificate",
  "Cargo Ship Safety Certificate",
  "Safety Management Certificate",
  "Load Line Certificate",
  "International Tonnage Certificate",
  "Drydocking Certificate",
  "Minimum Safe Manning Certificate",
  "Ship Sanitation Control Certificate",
  "Radio Station License",
  "P&I Insurance",
  "Hull & Machinery Insurance",
] as const;

export type CertStatusKey = "VALID" | "EXPIRING_SOON" | "CRITICAL" | "EXPIRED";
export const CERT_STATUS_LABELS: Record<CertStatusKey, string> = {
  VALID: "Valid",
  EXPIRING_SOON: "Expiring Soon",
  CRITICAL: "Critical",
  EXPIRED: "Expired",
};

// Full Tailwind class strings so the JIT compiler picks them up.
export const CERT_STATUS_CLASSES: Record<CertStatusKey, string> = {
  VALID: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  EXPIRING_SOON: "bg-yellow-50 text-yellow-800 ring-yellow-600/30",
  CRITICAL: "bg-orange-50 text-orange-700 ring-orange-600/30",
  EXPIRED: "bg-red-50 text-red-700 ring-red-600/30",
};

export const CERT_STATUS_DOT_CLASSES: Record<CertStatusKey, string> = {
  VALID: "bg-emerald-500",
  EXPIRING_SOON: "bg-yellow-500",
  CRITICAL: "bg-orange-500",
  EXPIRED: "bg-red-500",
};

// KPI threshold: pending work orders at or above this amount are flagged "High-value".
export const DEFAULT_APPROVAL_THRESHOLD = 50_000;

// Per-user reading preference (Settings → My profile). Stored in User.textSize.
export const TEXT_SIZES = ["Small", "Normal", "Large"] as const;
export type TextSizeKey = (typeof TEXT_SIZES)[number];
export const DEFAULT_TEXT_SIZE: TextSizeKey = "Normal";

export function normalizeTextSize(value: string | null | undefined): TextSizeKey {
  return (TEXT_SIZES as readonly string[]).includes(value ?? "") ? (value as TextSizeKey) : DEFAULT_TEXT_SIZE;
}

export const ROLE_CHANGE_STATUS_LABELS: Record<"PENDING" | "APPROVED" | "REJECTED", string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

/* -------------------------------------------------------------------------- */
/* Urgency / importance classification (Eisenhower matrix)                    */
/* -------------------------------------------------------------------------- */

export const PRIORITY_LEVELS = ["LOW", "MEDIUM", "HIGH"] as const;
export type PriorityLevelKey = (typeof PRIORITY_LEVELS)[number];
export const PRIORITY_LEVEL_LABELS: Record<PriorityLevelKey, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
};

export const QUADRANTS = ["DO_FIRST", "SCHEDULE", "DELEGATE", "LATER"] as const;
export type QuadrantKey = (typeof QUADRANTS)[number];
export const QUADRANT_META: Record<
  QuadrantKey,
  { label: string; action: string; description: string; tone: "red" | "blue" | "orange" | "slate"; dotClass: string }
> = {
  DO_FIRST: {
    label: "Do First",
    action: "Urgent + Important",
    description: "Act now — high urgency and high importance.",
    tone: "red",
    dotClass: "bg-red-500",
  },
  SCHEDULE: {
    label: "Schedule",
    action: "Important, not urgent",
    description: "Plan time on the calendar before it becomes urgent.",
    tone: "blue",
    dotClass: "bg-blue-500",
  },
  DELEGATE: {
    label: "Delegate",
    action: "Urgent, not important",
    description: "Hand off or simplify where possible.",
    tone: "orange",
    dotClass: "bg-orange-500",
  },
  LATER: {
    label: "Later",
    action: "Not urgent, not important",
    description: "Review later or drop if it no longer matters.",
    tone: "slate",
    dotClass: "bg-slate-400",
  },
};

export const TASK_STATUSES = ["OPEN", "IN_PROGRESS", "DONE"] as const;
export type TaskStatusKey = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_LABELS: Record<TaskStatusKey, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In Progress",
  DONE: "Done",
};

export const NOTIFICATION_KIND_LABELS = {
  ASSIGNMENT: "Assigned to you",
  DIGEST: "Daily digest",
  TASK: "Task",
  SYSTEM: "System",
} as const;
