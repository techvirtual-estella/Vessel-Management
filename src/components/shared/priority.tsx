import { cn } from "@/lib/utils";
import { Pill } from "@/components/shared/badges";
import { Field } from "@/components/shared/field";
import { SelectNative } from "@/components/shared/select-native";
import {
  PRIORITY_LEVELS,
  PRIORITY_LEVEL_LABELS,
  QUADRANT_META,
  ROLE_LABELS,
  type PriorityLevelKey,
  type QuadrantKey,
  type RoleKey,
} from "@/lib/constants";
import { isPriorityLevel, resolveQuadrant } from "@/lib/priority";

export type UserOptionLike = { id: string; name: string; role?: string };

const PRIORITY_TONES: Record<PriorityLevelKey, "slate" | "yellow" | "orange" | "red"> = {
  LOW: "slate",
  MEDIUM: "yellow",
  HIGH: "red",
};

/** Eisenhower quadrant pill with urgency/importance detail in the tooltip. */
export function QuadrantBadge({
  urgency,
  importance,
  overridden = false,
  className,
}: {
  urgency: string;
  importance: string;
  overridden?: boolean;
  className?: string;
}) {
  const u: PriorityLevelKey = isPriorityLevel(urgency) ? urgency : "LOW";
  const i: PriorityLevelKey = isPriorityLevel(importance) ? importance : "LOW";
  const quadrant: QuadrantKey = resolveQuadrant(u, i);
  const meta = QUADRANT_META[quadrant];
  return (
    <Pill
      tone={meta.tone}
      dot
      className={className}
    >
      <span title={`${meta.action} · Urgency: ${PRIORITY_LEVEL_LABELS[u]} · Importance: ${PRIORITY_LEVEL_LABELS[i]}${overridden ? " · manual override" : " · auto-suggested"}`}>
        {meta.label}
        {overridden ? <span aria-hidden> *</span> : null}
      </span>
    </Pill>
  );
}

/** Quadrant badge + compact Urgency / Importance level clues. */
export function PriorityBadges({
  urgency,
  importance,
  urgencyOverridden = false,
  importanceOverridden = false,
  className,
}: {
  urgency: string;
  importance: string;
  urgencyOverridden?: boolean;
  importanceOverridden?: boolean;
  className?: string;
}) {
  const u: PriorityLevelKey = isPriorityLevel(urgency) ? urgency : "LOW";
  const i: PriorityLevelKey = isPriorityLevel(importance) ? importance : "LOW";
  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)}>
      <QuadrantBadge
        urgency={u}
        importance={i}
        overridden={urgencyOverridden || importanceOverridden}
      />
      <span
        className="inline-flex items-center gap-1 text-[.7188rem] text-slate-500"
        title="Urgency / Importance (A = automatic suggestion)"
      >
        <span className={cn("size-1.5 rounded-full", PRIORITY_DOT[u])} />
        U:{PRIORITY_LEVEL_LABELS[u].slice(0, 1)}
        <span className="text-slate-300">/</span>
        <span className={cn("size-1.5 rounded-full", PRIORITY_DOT[i])} />
        I:{PRIORITY_LEVEL_LABELS[i].slice(0, 1)}
      </span>
    </div>
  );
}

const PRIORITY_DOT: Record<PriorityLevelKey, string> = {
  LOW: "bg-slate-400",
  MEDIUM: "bg-yellow-500",
  HIGH: "bg-red-500",
};

/** Auto / Low / Medium / High selects for urgency and importance overrides. */
export function PriorityOverrideFields({
  urgencyOverride,
  importanceOverride,
  suggested,
  idPrefix = "priority",
  hint,
  className,
}: {
  urgencyOverride?: string | null;
  importanceOverride?: string | null;
  suggested?: { urgency: PriorityLevelKey; importance: PriorityLevelKey };
  idPrefix?: string;
  hint?: string;
  className?: string;
}) {
  const currentU = isPriorityLevel(urgencyOverride ?? "") ? (urgencyOverride as PriorityLevelKey) : "";
  const currentI = isPriorityLevel(importanceOverride ?? "") ? (importanceOverride as PriorityLevelKey) : "";
  return (
    <div className={cn("space-y-2", className)}>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field
          label="Urgency"
          htmlFor={`${idPrefix}-urgency`}
          hint={hint ? undefined : "Auto: overdue / due in 7 days = High, 8–30 days = Medium, later = Low."}
        >
          <SelectNative id={`${idPrefix}-urgency`} name="urgencyOverride" defaultValue={currentU}>
            <option value="">
              Auto{suggested ? ` — ${PRIORITY_LEVEL_LABELS[suggested.urgency]}` : ""}
            </option>
            {PRIORITY_LEVELS.map((level) => (
              <option key={level} value={level}>
                {PRIORITY_LEVEL_LABELS[level]}
              </option>
            ))}
          </SelectNative>
        </Field>
        <Field
          label="Importance"
          htmlFor={`${idPrefix}-importance`}
          hint={hint ? undefined : "Auto: Critical/High severity or high cost = High."}
        >
          <SelectNative id={`${idPrefix}-importance`} name="importanceOverride" defaultValue={currentI}>
            <option value="">
              Auto{suggested ? ` — ${PRIORITY_LEVEL_LABELS[suggested.importance]}` : ""}
            </option>
            {PRIORITY_LEVELS.map((level) => (
              <option key={level} value={level}>
                {PRIORITY_LEVEL_LABELS[level]}
              </option>
            ))}
          </SelectNative>
        </Field>
      </div>
      {hint ? <p className="text-[.75rem] text-slate-500">{hint}</p> : null}
    </div>
  );
}

/** Optional owner / assignee picker used across module dialogs. */
export function UserSelectField({
  label,
  name,
  id,
  users,
  defaultValue,
  hint,
  className,
  unassignedLabel = "Unassigned",
}: {
  label: string;
  name: string;
  id: string;
  users: UserOptionLike[];
  defaultValue?: string | null;
  hint?: string;
  className?: string;
  unassignedLabel?: string;
}) {
  const current = defaultValue ?? "";
  const exists = !current || users.some((u) => u.id === current);
  return (
    <Field label={label} htmlFor={id} hint={hint} className={className}>
      <SelectNative id={id} name={name} defaultValue={current}>
        <option value="">{unassignedLabel}</option>
        {!exists ? <option value={current}>Inactive / unavailable user</option> : null}
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
            {u.role && u.role in ROLE_LABELS ? ` — ${ROLE_LABELS[u.role as RoleKey]}` : u.role ? ` — ${u.role}` : ""}
          </option>
        ))}
      </SelectNative>
    </Field>
  );
}

/** Small colored urgency/importance indicator for matrix cells and cards. */
export function PriorityLevelPill({ level, label }: { level: string; label: string }) {
  const key: PriorityLevelKey = isPriorityLevel(level) ? level : "LOW";
  return (
    <Pill tone={PRIORITY_TONES[key]} className="px-1.5 text-[.6875rem]">
      {label}: {PRIORITY_LEVEL_LABELS[key]}
    </Pill>
  );
}
