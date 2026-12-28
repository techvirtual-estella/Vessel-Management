"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Search, Settings2, Wrench, X } from "lucide-react";
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_LABELS,
  QUADRANTS,
  QUADRANT_META,
  SEVERITIES,
  SEVERITY_LABELS,
  WORK_ORDER_STATUSES,
  WORK_ORDER_STATUS_LABELS,
} from "@/lib/constants";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { SelectNative } from "@/components/shared/select-native";
import { TabNav } from "@/components/shared/tab-nav";

export type WoFilterRow = {
  id: string;
  status: string;
  severity: string;
  vesselId: string;
  quadrant: string;
  assignedToId: string;
  /** Lower-cased concatenation of every searchable field. */
  search: string;
  node: ReactNode;
  exportRow: Record<string, string | number | null | undefined>;
};

export type EqFilterRow = {
  id: string;
  category: string;
  vesselId: string;
  search: string;
  node: ReactNode;
  exportRow: Record<string, string | number | null | undefined>;
};

export type ExportBase = {
  filename: string;
  title: string;
  columns: { header: string; key: string }[];
  orientation?: "portrait" | "landscape";
};

export type MaintenanceVesselOption = { id: string; name: string };

const SEARCH_DEBOUNCE_MS = 250;

const filterInputClass =
  "h-9 w-full rounded-lg border border-input bg-white pr-3 pl-8 text-sm shadow-xs outline-none placeholder:text-slate-400 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40";

export function MaintenanceClient({
  tab,
  companyName,
  workOrders,
  equipment,
  vessels,
  users,
  focusId,
  initial,
  woExportBase,
  eqExportBase,
  kpiStrip,
  newWoButton,
  newEqButton,
  canManageDefects,
  canManageEquipment,
  canApprove,
}: {
  tab: "work-orders" | "equipment";
  companyName: string;
  workOrders: WoFilterRow[];
  equipment: EqFilterRow[];
  vessels: MaintenanceVesselOption[];
  users: { id: string; name: string }[];
  focusId: string;
  initial: { status: string; severity: string; vessel: string; category: string; q: string };
  woExportBase: ExportBase;
  eqExportBase: ExportBase;
  kpiStrip: ReactNode;
  newWoButton: ReactNode;
  newEqButton: ReactNode;
  canManageDefects: boolean;
  canManageEquipment: boolean;
  canApprove: boolean;
}) {
  // Filter state is local so selects apply instantly in the browser. The URL
  // params only seed the initial state (KPI quick links and shared links).
  const [status, setStatus] = useState(initial.status);
  const [severity, setSeverity] = useState(initial.severity);
  const [vessel, setVessel] = useState(initial.vessel);
  const [category, setCategory] = useState(initial.category);
  const [quadrant, setQuadrant] = useState("");
  const [assignee, setAssignee] = useState("");
  const [query, setQuery] = useState(initial.q);
  const [debouncedQuery, setDebouncedQuery] = useState(initial.q);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (tab !== "work-orders" || !focusId) return;
    const el = document.getElementById(`wo-${focusId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [tab, focusId]);

  const validStatus = (WORK_ORDER_STATUSES as readonly string[]).includes(status) ? status : "";
  const validSeverity = (SEVERITIES as readonly string[]).includes(severity) ? severity : "";
  const validCategory = (EQUIPMENT_CATEGORIES as readonly string[]).includes(category) ? category : "";
  const validQuadrant = (QUADRANTS as readonly string[]).includes(quadrant) ? quadrant : "";
  const validAssignee = users.some((u) => u.id === assignee) ? assignee : "";
  const woQuery = debouncedQuery.trim().toLowerCase();
  const eqQuery = debouncedQuery.trim().toLowerCase();

  // Rows that match the current status / severity / category (ignoring vessel
  // and text search). Used to narrow the vessel dropdown to vessels that
  // actually have records under the selected status/category.
  const statusScopedWos = useMemo(
    () =>
      workOrders
        .filter((wo) => (validStatus ? wo.status === validStatus : true))
        .filter((wo) => (validSeverity ? wo.severity === validSeverity : true))
        .filter((wo) => (validQuadrant ? wo.quadrant === validQuadrant : true))
        .filter((wo) => (validAssignee ? wo.assignedToId === validAssignee : true)),
    [workOrders, validStatus, validSeverity, validQuadrant, validAssignee],
  );

  const categoryScopedEquipment = useMemo(
    () => equipment.filter((item) => (validCategory ? item.category === validCategory : true)),
    [equipment, validCategory],
  );

  const woVesselOptions = useMemo(() => {
    const ids = new Set(statusScopedWos.map((wo) => wo.vesselId));
    return vessels.filter((v) => ids.has(v.id));
  }, [vessels, statusScopedWos]);

  const eqVesselOptions = useMemo(() => {
    const ids = new Set(categoryScopedEquipment.map((item) => item.vesselId));
    return vessels.filter((v) => ids.has(v.id));
  }, [vessels, categoryScopedEquipment]);

  const activeVesselOptions = tab === "work-orders" ? woVesselOptions : eqVesselOptions;

  // If the chosen vessel has no records under the newly selected status /
  // category, treat it as "All vessels" so results never silently vanish.
  const effectiveVessel =
    vessel && activeVesselOptions.some((v) => v.id === vessel) ? vessel : "";

  const filteredWos = useMemo(
    () =>
      statusScopedWos
        .filter((wo) => (effectiveVessel ? wo.vesselId === effectiveVessel : true))
        .filter((wo) => (woQuery ? wo.search.includes(woQuery) : true)),
    [statusScopedWos, effectiveVessel, woQuery],
  );

  const filteredEquipment = useMemo(
    () =>
      categoryScopedEquipment
        .filter((item) => (effectiveVessel ? item.vesselId === effectiveVessel : true))
        .filter((item) => (eqQuery ? item.search.includes(eqQuery) : true)),
    [categoryScopedEquipment, effectiveVessel, eqQuery],
  );

  const hasWoFilters = Boolean(
    validStatus || validSeverity || validQuadrant || validAssignee || effectiveVessel || query.trim(),
  );
  const hasEqFilters = Boolean(validCategory || effectiveVessel || query.trim());

  function clearWoFilters() {
    setStatus("");
    setSeverity("");
    setQuadrant("");
    setAssignee("");
    setVessel("");
    setQuery("");
    setDebouncedQuery("");
  }

  function clearEqFilters() {
    setCategory("");
    setVessel("");
    setQuery("");
    setDebouncedQuery("");
  }

  const woPayload: ExportPayload = {
    ...woExportBase,
    subtitle: `${companyName} · ${filteredWos.length} record(s)`,
    rows: filteredWos.map((row) => row.exportRow),
  };

  const eqPayload: ExportPayload = {
    ...eqExportBase,
    subtitle: `${companyName} · ${filteredEquipment.length} item(s)`,
    rows: filteredEquipment.map((row) => row.exportRow),
  };

  const vesselParam = effectiveVessel ? `vessel=${effectiveVessel}` : "";

  return (
    <div>
      <PageHeader
        title="Defects & Maintenance"
        description="Work order approval workflow and the fleet equipment register — every record tied to a vessel."
        actions={
          tab === "work-orders" ? (
            <>
              <ExportButtons payload={woPayload} />
              {newWoButton}
            </>
          ) : (
            <>
              <ExportButtons payload={eqPayload} />
              {newEqButton}
            </>
          )
        }
      />

      <TabNav
        current={tab}
        tabs={[
          {
            key: "work-orders",
            label: "Work orders",
            count: workOrders.length,
            href: `/maintenance?tab=work-orders${vesselParam ? `&${vesselParam}` : ""}`,
          },
          {
            key: "equipment",
            label: "Equipment register",
            count: equipment.length,
            href: `/maintenance?tab=equipment${vesselParam ? `&${vesselParam}` : ""}`,
          },
        ]}
      />

      {kpiStrip}

      {tab === "work-orders" ? (
        <div className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          {/* Filters — instant: selects apply on change, search debounces ~250ms */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3.5">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search WO #, description, asset…"
                aria-label="Search work orders"
                className={filterInputClass}
              />
            </div>
            <SelectNative
              value={validStatus}
              onChange={(event) => setStatus(event.target.value)}
              aria-label="Filter by status"
              wrapperClassName="w-[160px]"
            >
              <option value="">All statuses</option>
              {WORK_ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {WORK_ORDER_STATUS_LABELS[s]}
                </option>
              ))}
            </SelectNative>
            <SelectNative
              value={validSeverity}
              onChange={(event) => setSeverity(event.target.value)}
              aria-label="Filter by severity"
              wrapperClassName="w-[130px]"
            >
              <option value="">All severities</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {SEVERITY_LABELS[s]}
                </option>
              ))}
            </SelectNative>
            <SelectNative
              value={validQuadrant}
              onChange={(event) => setQuadrant(event.target.value)}
              aria-label="Filter by priority quadrant"
              wrapperClassName="w-[150px]"
            >
              <option value="">All priorities</option>
              {QUADRANTS.map((q) => (
                <option key={q} value={q}>
                  {QUADRANT_META[q].label}
                </option>
              ))}
            </SelectNative>
            <SelectNative
              value={validAssignee}
              onChange={(event) => setAssignee(event.target.value)}
              aria-label="Filter by assigned owner"
              wrapperClassName="w-[150px]"
            >
              <option value="">All owners</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </SelectNative>
            <SelectNative
              value={effectiveVessel}
              onChange={(event) => setVessel(event.target.value)}
              aria-label="Filter by vessel"
              wrapperClassName="w-[150px]"
            >
              <option value="">All vessels</option>
              {woVesselOptions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </SelectNative>
            {hasWoFilters ? (
              <button
                type="button"
                onClick={clearWoFilters}
                className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="size-3.5" /> Clear
              </button>
            ) : null}
            <span className="ml-auto text-[.75rem] text-slate-400">Filters apply instantly</span>
          </div>

          {filteredWos.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Wrench}
                title={hasWoFilters ? "No work orders match these filters" : "No work orders yet"}
                description={
                  hasWoFilters
                    ? "Try clearing the search or filters to see all work orders."
                    : canManageDefects
                      ? "Report a defect to start the approval workflow: Reported → Pending Approval → In Progress → Closed."
                      : "Work orders raised by the technical team will appear here."
                }
                action={
                  hasWoFilters ? (
                    <button
                      type="button"
                      onClick={clearWoFilters}
                      className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Clear filters
                    </button>
                  ) : canManageDefects ? (
                    newWoButton
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1240px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                    <th className="px-5 py-3">WO # / Severity</th>
                    <th className="px-4 py-3">Vessel / Asset</th>
                    <th className="px-4 py-3">Defect description</th>
                    <th className="px-4 py-3">Priority / Owner</th>
                    <th className="px-4 py-3">Cost &amp; downtime</th>
                    <th className="px-4 py-3">Status &amp; approval trail</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredWos.map((row) => (
                    <FragmentRow key={row.id} node={row.node} />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            <span>
              Showing {filteredWos.length} of {workOrders.length} work order(s)
              {hasWoFilters ? " (filtered)" : ""}
            </span>
            <span className="text-slate-400">
              Workflow: Reported → Pending Approval → In Progress → Closed · Rejected items can be reopened
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3.5">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search equipment, model, serial…"
                aria-label="Search equipment"
                className={filterInputClass}
              />
            </div>
            <SelectNative
              value={validCategory}
              onChange={(event) => setCategory(event.target.value)}
              aria-label="Filter by category"
              wrapperClassName="w-[190px]"
            >
              <option value="">All categories</option>
              {EQUIPMENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {EQUIPMENT_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </SelectNative>
            <SelectNative
              value={effectiveVessel}
              onChange={(event) => setVessel(event.target.value)}
              aria-label="Filter by vessel"
              wrapperClassName="w-[150px]"
            >
              <option value="">All vessels</option>
              {eqVesselOptions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </SelectNative>
            {hasEqFilters ? (
              <button
                type="button"
                onClick={clearEqFilters}
                className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="size-3.5" /> Clear
              </button>
            ) : null}
            <span className="ml-auto text-[.75rem] text-slate-400">Filters apply instantly</span>
          </div>

          {filteredEquipment.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Settings2}
                title={hasEqFilters ? "No equipment matches these filters" : "No equipment registered yet"}
                description={
                  hasEqFilters
                    ? "Try clearing the search or filters."
                    : canManageEquipment
                      ? "Add main engines, auxiliaries, ramps, steering gear, LSA and FFE so defects can be linked to the right asset."
                      : "Equipment added by the technical team will appear here."
                }
                action={
                  hasEqFilters ? (
                    <button
                      type="button"
                      onClick={clearEqFilters}
                      className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Clear filters
                    </button>
                  ) : canManageEquipment ? (
                    newEqButton
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                    <th className="px-5 py-3">Equipment</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Vessel</th>
                    <th className="px-4 py-3">Running hours</th>
                    <th className="px-4 py-3">Last service</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEquipment.map((row) => (
                    <FragmentRow key={row.id} node={row.node} />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            <span>
              Showing {filteredEquipment.length} of {equipment.length} equipment item(s)
              {hasEqFilters ? " (filtered)" : ""}
            </span>
            <span className="text-slate-400">Equipment with linked work orders cannot be deleted</span>
          </div>
        </div>
      )}

      {!canManageDefects && !canManageEquipment ? (
        <p className="mt-3 text-xs text-slate-500">
          Your role can view defects, work orders and equipment. Technical Superintendents, Fleet Managers and System
          Admins maintain these records{canApprove ? "; you can approve or reject pending work orders." : "."}
        </p>
      ) : !canApprove && canManageDefects ? (
        <p className="mt-3 text-xs text-slate-500">
          You can raise, submit, edit and close work orders. Approval decisions are made by Fleet Managers, Executives
          and System Admins.
        </p>
      ) : null}
    </div>
  );
}

/** Renders a server-rendered <tr> node inside the filtered table body. */
function FragmentRow({ node }: { node: ReactNode }) {
  return <>{node}</>;
}
