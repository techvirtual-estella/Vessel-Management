import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  AUDIT_TYPE_LABELS,
  BUNKER_GRADE_META,
  CERT_STATUS_CLASSES,
  CERT_STATUS_DOT_CLASSES,
  CERT_STATUS_LABELS,
  DRYDOCK_STATUS_LABELS,
  JOB_ORDER_STATUS_LABELS,
  NCR_STATUS_LABELS,
  OPEX_CATEGORY_LABELS,
  PLAN_STATUS_LABELS,
  SEVERITY_LABELS,
  VESSEL_STATUS_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type AuditTypeKey,
  type BunkerGradeKey,
  type DrydockStatusKey,
  type JobOrderStatusKey,
  type NcrStatusKey,
  type PlanStatusKey,
  type OpexCategoryKey,
  type SeverityKey,
  type VesselStatusKey,
  type WorkOrderStatusKey,
} from "@/lib/constants";
import { getCertStatus } from "@/lib/cert-status";

export type Tone = "slate" | "blue" | "teal" | "green" | "yellow" | "orange" | "red" | "violet";

const TONE_CLASSES: Record<Tone, string> = {
  slate: "bg-slate-100 text-slate-700 ring-slate-500/15",
  blue: "bg-blue-50 text-blue-700 ring-blue-600/20",
  teal: "bg-teal-50 text-teal-700 ring-teal-600/20",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  yellow: "bg-yellow-50 text-yellow-800 ring-yellow-600/30",
  orange: "bg-orange-50 text-orange-700 ring-orange-600/30",
  red: "bg-red-50 text-red-700 ring-red-600/25",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/20",
};

const TONE_DOTS: Record<Tone, string> = {
  slate: "bg-slate-500",
  blue: "bg-blue-500",
  teal: "bg-teal-500",
  green: "bg-emerald-500",
  yellow: "bg-yellow-500",
  orange: "bg-orange-500",
  red: "bg-red-500",
  violet: "bg-violet-500",
};

export function Pill({
  tone = "slate",
  dot = false,
  children,
  className,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[.75rem] font-medium whitespace-nowrap ring-1 ring-inset",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {dot ? <span className={cn("size-1.5 rounded-full", TONE_DOTS[tone])} /> : null}
      {children}
    </span>
  );
}

const VESSEL_TONES: Record<VesselStatusKey, Tone> = {
  IN_SERVICE: "green",
  DRYDOCK: "blue",
  STANDBY: "yellow",
  UNDER_REPAIR: "orange",
};

export function VesselStatusBadge({ status }: { status: string }) {
  const key = status as VesselStatusKey;
  return (
    <Pill tone={VESSEL_TONES[key] ?? "slate"} dot>
      {VESSEL_STATUS_LABELS[key] ?? status}
    </Pill>
  );
}

const SEVERITY_TONES: Record<SeverityKey, Tone> = {
  LOW: "slate",
  MEDIUM: "yellow",
  HIGH: "orange",
  CRITICAL: "red",
};

export function SeverityBadge({ severity }: { severity: string }) {
  const key = severity as SeverityKey;
  return (
    <Pill tone={SEVERITY_TONES[key] ?? "slate"}>
      {SEVERITY_LABELS[key] ?? severity}
      {key === "CRITICAL" ? " ●" : ""}
    </Pill>
  );
}

const WO_TONES: Record<WorkOrderStatusKey, Tone> = {
  REPORTED: "slate",
  PENDING_APPROVAL: "yellow",
  IN_PROGRESS: "blue",
  CLOSED: "green",
  REJECTED: "red",
};

export function WorkOrderStatusBadge({ status }: { status: string }) {
  const key = status as WorkOrderStatusKey;
  return (
    <Pill tone={WO_TONES[key] ?? "slate"} dot={key === "PENDING_APPROVAL" || key === "IN_PROGRESS"}>
      {WORK_ORDER_STATUS_LABELS[key] ?? status}
    </Pill>
  );
}

const NCR_TONES: Record<NcrStatusKey, Tone> = {
  OPEN: "blue",
  IN_PROGRESS: "yellow",
  CLOSED: "green",
};

export function NcrStatusBadge({ status }: { status: string }) {
  const key = status as NcrStatusKey;
  return (
    <Pill tone={NCR_TONES[key] ?? "slate"} dot>
      {NCR_STATUS_LABELS[key] ?? status}
    </Pill>
  );
}

const OPEX_TONES: Record<OpexCategoryKey, Tone> = {
  FUEL: "blue",
  REPAIR: "orange",
  DRYDOCK: "violet",
  CREW: "teal",
  OTHER: "slate",
};

export function OpexCategoryBadge({ category }: { category: string }) {
  const key = category as OpexCategoryKey;
  return <Pill tone={OPEX_TONES[key] ?? "slate"}>{OPEX_CATEGORY_LABELS[key] ?? category}</Pill>;
}

const DRYDOCK_TONES: Record<DrydockStatusKey, Tone> = {
  PLANNED: "teal",
  IN_PROGRESS: "blue",
  COMPLETED: "green",
  CANCELLED: "slate",
};

export function DrydockStatusBadge({ status }: { status: string }) {
  const key = status as DrydockStatusKey;
  return (
    <Pill tone={DRYDOCK_TONES[key] ?? "slate"} dot={key === "IN_PROGRESS"}>
      {DRYDOCK_STATUS_LABELS[key] ?? status}
    </Pill>
  );
}

const PLAN_TONES: Record<PlanStatusKey, Tone> = {
  DRAFT: "slate",
  SUBMITTED: "yellow",
  APPROVED: "green",
  REVISION_REQUIRED: "orange",
  REVISED: "teal",
};

export function PlanStatusBadge({ status }: { status: string }) {
  const key = status as PlanStatusKey;
  return (
    <Pill tone={PLAN_TONES[key] ?? "slate"} dot={key === "SUBMITTED" || key === "REVISION_REQUIRED"}>
      {PLAN_STATUS_LABELS[key] ?? status}
    </Pill>
  );
}

const JOB_ORDER_TONES: Record<JobOrderStatusKey, Tone> = {
  PLANNED: "slate",
  IN_PROGRESS: "blue",
  COMPLETED: "green",
  CANCELLED: "slate",
};

export function JobOrderStatusBadge({ status }: { status: string }) {
  const key = status as JobOrderStatusKey;
  return (
    <Pill tone={JOB_ORDER_TONES[key] ?? "slate"} dot={key === "IN_PROGRESS"}>
      {JOB_ORDER_STATUS_LABELS[key] ?? status}
    </Pill>
  );
}

export function BunkerGradeBadge({ grade }: { grade: string }) {
  const key = grade as BunkerGradeKey;
  return (
    <span className="inline-flex h-5 items-center rounded-md bg-slate-100 px-1.5 font-mono text-[.75rem] font-medium whitespace-nowrap text-slate-700">
      {BUNKER_GRADE_META[key]?.shortLabel ?? grade}
    </span>
  );
}

export function AuditTypeBadge({ auditType }: { auditType: string }) {
  const key = auditType as AuditTypeKey;
  return (
    <span className="inline-flex h-5 items-center rounded-md border border-slate-200 bg-white px-1.5 text-[.75rem] font-medium text-slate-600">
      {AUDIT_TYPE_LABELS[key] ?? auditType}
    </span>
  );
}

/** Colour-coded certificate expiry badge: Valid / Expiring Soon / Critical / Expired. */
export function CertExpiryBadge({ expiryDate }: { expiryDate: Date | string }) {
  const { status, days } = getCertStatus(expiryDate);
  return (
    <span
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[.75rem] font-medium whitespace-nowrap ring-1 ring-inset",
        CERT_STATUS_CLASSES[status],
      )}
      title={days < 0 ? `Expired ${Math.abs(days)} day(s) ago` : `${days} day(s) until expiry`}
    >
      <span className={cn("size-1.5 rounded-full", CERT_STATUS_DOT_CLASSES[status])} />
      {CERT_STATUS_LABELS[status]}
    </span>
  );
}

export { TONE_DOTS, TONE_CLASSES };
