import Link from "next/link";
import { Archive, FileCheck2, FileText, Search, ShieldAlert, TriangleAlert, X } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  CERT_DOC_TYPES,
  CERT_STATUS_LABELS,
  QUADRANTS,
  QUADRANT_META,
  VESSEL_TYPE_LABELS,
  type CertStatusKey,
  type QuadrantKey,
  type VesselTypeKey,
} from "@/lib/constants";
import { daysUntil, formatDate, toIsoDate, todayIso } from "@/lib/dates";
import { getCertStatus } from "@/lib/cert-status";
import { getActiveUserOptions } from "@/lib/people";
import { resolvePriorityFor, suggestPriority, type PriorityPair } from "@/lib/priority";
import { CertExpiryBadge, Pill } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { PriorityBadges } from "@/components/shared/priority";
import { SelectNative } from "@/components/shared/select-native";
import { TabNav } from "@/components/shared/tab-nav";
import {
  AddCertificateButton,
  CertificateRowActions,
  type CertHistoryVersion,
  type CertRow,
} from "./certificate-dialogs";

export const metadata = { title: "Certificate Vault" };
export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

const STATUS_KEYS: CertStatusKey[] = ["VALID", "EXPIRING_SOON", "CRITICAL", "EXPIRED"];

const STATUS_CARD_TONES: Record<CertStatusKey, { icon: string; dot: string }> = {
  VALID: { icon: "bg-emerald-50 text-emerald-600", dot: "bg-emerald-500" },
  EXPIRING_SOON: { icon: "bg-yellow-50 text-yellow-700", dot: "bg-yellow-500" },
  CRITICAL: { icon: "bg-orange-50 text-orange-600", dot: "bg-orange-500" },
  EXPIRED: { icon: "bg-red-50 text-red-600", dot: "bg-red-500" },
};

const STATUS_HINTS: Record<CertStatusKey, string> = {
  VALID: "More than 90 days to expiry",
  EXPIRING_SOON: "30–90 days to expiry",
  CRITICAL: "Fewer than 30 days to expiry",
  EXPIRED: "Past the expiry date",
};

export default async function CertificatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requireUser();
  const settings = await getSettings();
  const canManage = can(user.role, "certificates.manage");

  const statusFilter = one(params.status);
  const lifecycleParam = one(params.lifecycle);
  const lifecycle = lifecycleParam === "archived" || lifecycleParam === "all" ? lifecycleParam : "active";
  const vesselFilter = one(params.vessel);
  const typeFilter = one(params.type);
  const priorityRaw = one(params.priority);
  const priorityFilter = (QUADRANTS as readonly string[]).includes(priorityRaw) ? priorityRaw : "";
  const ownerFilter = one(params.owner);
  const searchQuery = one(params.q);
  const focusId = one(params.focus);

  const [vessels, users, allCerts] = await Promise.all([
    prisma.vessel.findMany({ select: { id: true, name: true, type: true }, orderBy: { name: "asc" } }),
    getActiveUserOptions(),
    prisma.certificate.findMany({
      include: {
        vessel: { select: { id: true, name: true } },
        file: { select: { id: true, originalName: true, size: true } },
        responsibleUser: { select: { id: true, name: true } },
      },
      orderBy: [{ vessel: { name: "asc" } }, { docType: "asc" }, { version: "desc" }],
    }),
  ]);

  type CertWithRelations = (typeof allCerts)[number];

  const ownerFilterValue = users.some((u) => u.id === ownerFilter) ? ownerFilter : "";

  const toRow = (
    cert: CertWithRelations,
  ): CertRow & {
    statusKey: CertStatusKey;
    days: number;
    issueIso: string;
    expiryIso: string;
    archivedLabel: string | null;
    fileName: string;
    fileSize: number;
    urgency: PriorityPair["urgency"];
    importance: PriorityPair["importance"];
    quadrant: QuadrantKey;
    overridden: boolean;
  } => {
    const status = getCertStatus(cert.expiryDate);
    const days = daysUntil(cert.expiryDate);
    const baseInput = { daysUntilDue: days, defaultImportance: "HIGH" as const };
    const suggested = suggestPriority(baseInput);
    const resolved = resolvePriorityFor({
      ...baseInput,
      urgencyOverride: cert.urgencyOverride,
      importanceOverride: cert.importanceOverride,
    });
    const quadrant: QuadrantKey =
      resolved.urgency !== "LOW" && resolved.importance !== "LOW"
        ? "DO_FIRST"
        : resolved.urgency === "LOW" && resolved.importance !== "LOW"
          ? "SCHEDULE"
          : resolved.urgency !== "LOW" && resolved.importance === "LOW"
            ? "DELEGATE"
            : "LATER";
    return {
      id: cert.id,
      vesselId: cert.vesselId,
      vesselName: cert.vessel.name,
      docType: cert.docType,
      certNumber: cert.certNumber,
      issueDate: toIsoDate(cert.issueDate),
      expiryDate: toIsoDate(cert.expiryDate),
      issueIso: toIsoDate(cert.issueDate),
      expiryIso: toIsoDate(cert.expiryDate),
      notes: cert.notes ?? "",
      lifecycle: cert.lifecycle,
      version: cert.version,
      fileId: cert.fileId,
      fileName: cert.file?.originalName ?? "",
      fileSize: cert.file?.size ?? 0,
      statusKey: status.status,
      days,
      archivedLabel: cert.archivedAt ? toIsoDate(cert.archivedAt) : null,
      responsibleUserId: cert.responsibleUserId ?? "",
      responsibleName: cert.responsibleUser?.name ?? null,
      urgencyOverride: cert.urgencyOverride ?? "",
      importanceOverride: cert.importanceOverride ?? "",
      suggested,
      urgency: resolved.urgency,
      importance: resolved.importance,
      quadrant,
      overridden: Boolean(cert.urgencyOverride || cert.importanceOverride),
    };
  };

  const rows = allCerts.map(toRow);
  const activeRows = rows.filter((r) => r.lifecycle === "ACTIVE");
  const archivedRows = rows.filter((r) => r.lifecycle === "ARCHIVED");

  // Unfiltered active vault counts for the KPI strip.
  const statusCounts: Record<CertStatusKey, number> = { VALID: 0, EXPIRING_SOON: 0, CRITICAL: 0, EXPIRED: 0 };
  for (const row of activeRows) statusCounts[row.statusKey] += 1;

  // History grouped by vessel + document type (newest version first).
  const historyMap = new Map<string, CertHistoryVersion[]>();
  for (const row of rows) {
    const key = `${row.vesselId}::${row.docType}`;
    const list = historyMap.get(key) ?? [];
    list.push({
      id: row.id,
      version: row.version,
      lifecycle: row.lifecycle,
      certNumber: row.certNumber,
      issueDate: row.issueDate,
      expiryDate: row.expiryDate,
      notes: row.notes,
      fileId: row.fileId,
      archivedLabel: row.archivedLabel,
    });
    historyMap.set(key, list);
  }
  for (const list of historyMap.values()) list.sort((a, b) => b.version - a.version);

  // Apply lifecycle + filters.
  const lifecycleRows = lifecycle === "active" ? activeRows : lifecycle === "archived" ? archivedRows : rows;
  const query = searchQuery.toLowerCase();
  const filtered = lifecycleRows
    .filter((row) => (statusFilter && STATUS_KEYS.includes(statusFilter as CertStatusKey) ? row.statusKey === statusFilter : true))
    .filter((row) => (vesselFilter ? row.vesselId === vesselFilter : true))
    .filter((row) => (typeFilter ? row.docType === typeFilter : true))
    .filter((row) => (priorityFilter ? row.quadrant === priorityFilter : true))
    .filter((row) => (ownerFilterValue ? row.responsibleUserId === ownerFilterValue : true))
    .filter((row) =>
      query
        ? [row.docType, row.certNumber, row.notes, row.vesselName, row.responsibleName ?? ""].some((field) =>
            field.toLowerCase().includes(query),
          )
        : true,
    )
    .sort((a, b) => {
      if (lifecycle === "archived") {
        return a.vesselName.localeCompare(b.vesselName) || a.docType.localeCompare(b.docType) || b.version - a.version;
      }
      return a.expiryIso.localeCompare(b.expiryIso) || a.vesselName.localeCompare(b.vesselName);
    });

  const docTypeOptions = Array.from(new Set<string>([...CERT_DOC_TYPES, ...rows.map((r) => r.docType)]));

  // URL helper that keeps the non-lifecycle filters.
  const keep = new URLSearchParams();
  if (vesselFilter) keep.set("vessel", vesselFilter);
  if (typeFilter) keep.set("type", typeFilter);
  if (priorityFilter) keep.set("priority", priorityFilter);
  if (ownerFilterValue) keep.set("owner", ownerFilterValue);
  if (searchQuery) keep.set("q", searchQuery);
  function hrefWith(overrides: Record<string, string | undefined>, keepLifecycle = true): string {
    const p = new URLSearchParams();
    if (keepLifecycle && lifecycle !== "active") p.set("lifecycle", lifecycle);
    for (const [key, value] of keep.entries()) p.set(key, value);
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined || value === "") p.delete(key);
      else p.set(key, value);
    }
    const s = p.toString();
    return `/certificates${s ? `?${s}` : ""}`;
  }

  const hasFilters = Boolean(statusFilter || vesselFilter || typeFilter || priorityFilter || ownerFilterValue || searchQuery);

  const exportPayload: ExportPayload = {
    filename: "certificate-register",
    title: "Certificate Register",
    subtitle: `${settings.companyName} · ${lifecycle === "active" ? "Active vault" : lifecycle === "archived" ? "Archived history" : "All versions"} · ${filtered.length} record(s)`,
    orientation: "landscape",
    columns: [
      { header: "Vessel", key: "vessel" },
      { header: "Document", key: "docType" },
      { header: "Version", key: "version" },
      { header: "Lifecycle", key: "lifecycle" },
      { header: "Certificate No.", key: "certNumber" },
      { header: "Issue Date", key: "issueDate" },
      { header: "Expiry Date", key: "expiryDate" },
      { header: "Days to Expiry", key: "days" },
      { header: "Expiry Status", key: "status" },
      { header: "Priority", key: "priority" },
      { header: "Responsible Owner", key: "owner" },
      { header: "Archived On", key: "archived" },
      { header: "File", key: "file" },
      { header: "Notes", key: "notes" },
    ],
    rows: filtered.map((row) => ({
      vessel: row.vesselName,
      docType: row.docType,
      version: `v${row.version}`,
      lifecycle: row.lifecycle === "ACTIVE" ? "Active" : "Archived",
      certNumber: row.certNumber,
      issueDate: row.issueDate,
      expiryDate: row.expiryDate,
      days: row.days,
      status: CERT_STATUS_LABELS[row.statusKey],
      priority: `${QUADRANT_META[row.quadrant].label} (U ${row.urgency} / I ${row.importance})`,
      owner: row.responsibleName ?? "",
      archived: row.archivedLabel ?? "",
      file: row.fileName,
      notes: row.notes,
    })),
  };

  const totalAll = rows.length;

  return (
    <div>
      <PageHeader
        title="Certificate Vault"
        description="Statutory certificates with automatic expiry colour-coding, private PDF storage and full version history. Superseded versions are archived — never deleted."
        actions={
          <>
            <ExportButtons payload={exportPayload} />
            {canManage ? <AddCertificateButton vessels={vessels} users={users} defaultVesselId={vesselFilter || undefined} /> : null}
          </>
        }
      />

      {/* KPI strip + colour filter */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-5">
        <Link
          href={hrefWith({ status: undefined, lifecycle: "active" })}
          className={`rounded-xl border bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:shadow-md ${
            !statusFilter ? "border-[#0c2140]/40 ring-2 ring-[#0c2140]/10" : "border-slate-200/80 hover:border-slate-300"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Active certificates</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
              <FileCheck2 className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {activeRows.length}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {archivedRows.length} archived version{archivedRows.length === 1 ? "" : "s"} preserved
          </div>
        </Link>

        {STATUS_KEYS.map((key) => {
          const selected = statusFilter === key;
          const tones = STATUS_CARD_TONES[key];
          const Icon = key === "VALID" ? FileCheck2 : key === "EXPIRING_SOON" ? TriangleAlert : key === "CRITICAL" ? ShieldAlert : Archive;
          return (
            <Link
              key={key}
              href={hrefWith({ status: selected ? undefined : key, lifecycle: "active" })}
              className={`rounded-xl border bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:shadow-md ${
                selected ? "border-[#0c2140]/40 ring-2 ring-[#0c2140]/10" : "border-slate-200/80 hover:border-slate-300"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  {CERT_STATUS_LABELS[key]}
                </span>
                <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${tones.icon}`}>
                  <Icon className="size-4" />
                </span>
              </div>
              <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
                {statusCounts[key]}
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                <span className={`size-2 rounded-full ${tones.dot}`} />
                {STATUS_HINTS[key]}
              </div>
            </Link>
          );
        })}
      </div>

      <p className="mt-3 mb-5 text-[.7813rem] text-slate-500">
        Colour key for active certificates:{" "}
        <span className="font-medium text-emerald-700">Green — Valid (&gt; 90 days)</span> ·{" "}
        <span className="font-medium text-yellow-700">Yellow — Expiring Soon (30–90 days)</span> ·{" "}
        <span className="font-medium text-orange-700">Orange — Critical (&lt; 30 days)</span> ·{" "}
        <span className="font-medium text-red-700">Red — Expired</span>. Days are counted against today, {todayIso()}.
      </p>

      {/* Lifecycle tabs + filters + table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 pt-4 pb-3">
          <TabNav
            current={lifecycle}
            tabs={[
              { key: "active", label: "Active vault", count: activeRows.length, href: hrefWith({ lifecycle: undefined }) },
              { key: "archived", label: "Archived history", count: archivedRows.length, href: hrefWith({ lifecycle: "archived" }) },
              { key: "all", label: "All versions", count: totalAll, href: hrefWith({ lifecycle: "all" }) },
            ]}
          />
          <form method="GET" action="/certificates" className="flex flex-1 flex-wrap items-center justify-end gap-2">
            {lifecycle !== "active" ? <input type="hidden" name="lifecycle" value={lifecycle} /> : null}
            <div className="relative min-w-[190px] flex-1 sm:max-w-[240px]">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                name="q"
                defaultValue={searchQuery}
                placeholder="Search cert no., notes…"
                aria-label="Search certificates"
                className="h-9 w-full rounded-lg border border-input bg-white pr-3 pl-8 text-sm shadow-xs outline-none placeholder:text-slate-400 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
              />
            </div>
            <SelectNative name="vessel" defaultValue={vesselFilter} aria-label="Filter by vessel" wrapperClassName="w-[150px]">
              <option value="">All vessels</option>
              {vessels.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </SelectNative>
            <SelectNative name="type" defaultValue={typeFilter} aria-label="Filter by document type" wrapperClassName="w-[190px]">
              <option value="">All document types</option>
              {docTypeOptions.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </SelectNative>
            <SelectNative name="status" defaultValue={statusFilter} aria-label="Filter by expiry status" wrapperClassName="w-[140px]">
              <option value="">All statuses</option>
              {STATUS_KEYS.map((key) => (
                <option key={key} value={key}>
                  {CERT_STATUS_LABELS[key]}
                </option>
              ))}
            </SelectNative>
            <SelectNative name="priority" defaultValue={priorityFilter} aria-label="Filter by priority quadrant" wrapperClassName="w-[150px]">
              <option value="">All priorities</option>
              {QUADRANTS.map((q) => (
                <option key={q} value={q}>
                  {QUADRANT_META[q].label}
                </option>
              ))}
            </SelectNative>
            <SelectNative name="owner" defaultValue={ownerFilterValue} aria-label="Filter by responsible owner" wrapperClassName="w-[150px]">
              <option value="">All owners</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </SelectNative>
            <button
              type="submit"
              className="inline-flex h-9 items-center rounded-lg bg-[#0c2140] px-3 text-[.875rem] font-medium text-white transition-colors hover:bg-[#14315c]"
            >
              Apply
            </button>
            {hasFilters ? (
              <Link
                href={`/certificates${lifecycle !== "active" ? `?lifecycle=${lifecycle}` : ""}`}
                className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="size-3.5" /> Clear
              </Link>
            ) : null}
          </form>
        </div>

        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={FileText}
              title={hasFilters ? "No certificates match these filters" : lifecycle === "archived" ? "No archived versions yet" : "No certificates in the vault"}
              description={
                hasFilters
                  ? "Try clearing the search or switching lifecycle tabs."
                  : canManage
                    ? "Upload the first statutory certificate, or register a vessel first if the fleet is empty."
                    : "Certificates uploaded by the Document Controller or Fleet Manager will appear here."
              }
              action={
                hasFilters ? (
                  <Link
                    href={`/certificates${lifecycle !== "active" ? `?lifecycle=${lifecycle}` : ""}`}
                    className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Clear filters
                  </Link>
                ) : canManage && lifecycle === "active" ? (
                  <AddCertificateButton vessels={vessels} users={users} defaultVesselId={vesselFilter || undefined} />
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1280px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                  <th className="px-5 py-3">Vessel</th>
                  <th className="px-4 py-3">Certificate</th>
                  <th className="px-4 py-3">Cert no.</th>
                  <th className="px-4 py-3">Issued</th>
                  <th className="px-4 py-3">Expiry</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">File</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => (
                  <tr
                    key={row.id}
                    id={`cert-${row.id}`}
                    className={`align-top transition-colors hover:bg-slate-50/60 ${row.id === focusId ? "bg-teal-50/60 ring-1 ring-inset ring-teal-300" : ""}`}
                  >
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/vessels/${row.vesselId}`}
                        className="text-[.875rem] font-medium text-slate-800 hover:text-teal-700 hover:underline"
                      >
                        {row.vesselName}
                      </Link>
                      <div className="mt-0.5 text-[.75rem] text-slate-400">
                        {(() => {
                          const t = vessels.find((v) => v.id === row.vesselId)?.type as VesselTypeKey | undefined;
                          return t ? VESSEL_TYPE_LABELS[t] ?? t : "";
                        })()}
                      </div>
                    </td>
                    <td className="max-w-[260px] px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[.875rem] font-medium text-slate-800">{row.docType}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[.7188rem] font-medium text-slate-500">
                          v{row.version}
                        </span>
                      </div>
                      {row.notes ? (
                        <p className="mt-1 line-clamp-2 text-[.7813rem] leading-relaxed text-slate-500" title={row.notes}>
                          {row.notes}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs whitespace-nowrap text-slate-600">{row.certNumber}</td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600 tabular-nums">
                      {formatDate(row.issueDate)}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-700 tabular-nums">
                      <div className="font-medium">{formatDate(row.expiryDate)}</div>
                      <div className="mt-0.5 text-[.75rem] text-slate-400">
                        {row.days < 0
                          ? `${Math.abs(row.days)}d past expiry`
                          : row.days === 0
                            ? "Expires today"
                            : `${row.days}d left`}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {row.lifecycle === "ACTIVE" ? (
                        <CertExpiryBadge expiryDate={row.expiryDate} />
                      ) : (
                        <div className="space-y-1">
                          <Pill tone="slate" dot>
                            Archived
                          </Pill>
                          {row.archivedLabel ? (
                            <div className="text-[.75rem] text-slate-400">on {formatDate(row.archivedLabel)}</div>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <PriorityBadges
                        urgency={row.urgency}
                        importance={row.importance}
                        urgencyOverridden={Boolean(row.urgencyOverride)}
                        importanceOverridden={Boolean(row.importanceOverride)}
                      />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {row.responsibleName ?? <span className="text-slate-400">Unassigned</span>}
                    </td>
                    <td className="px-4 py-3.5">
                      {row.fileId ? (
                        <a
                          href={`/api/files/open/${row.fileId}`}
                          target="_blank"
                          rel="noreferrer"
                          title={`${row.fileName} (${(row.fileSize / 1024).toFixed(0)} KB)`}
                          className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-teal-700 hover:underline"
                        >
                          <FileText className="size-3.5" /> View PDF
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">No file</span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <CertificateRowActions
                        cert={{
                          id: row.id,
                          vesselId: row.vesselId,
                          vesselName: row.vesselName,
                          docType: row.docType,
                          certNumber: row.certNumber,
                          issueDate: row.issueDate,
                          expiryDate: row.expiryDate,
                          notes: row.notes,
                          lifecycle: row.lifecycle,
                          version: row.version,
                          fileId: row.fileId,
                          responsibleUserId: row.responsibleUserId,
                          responsibleName: row.responsibleName,
                          urgencyOverride: row.urgencyOverride,
                          importanceOverride: row.importanceOverride,
                          suggested: row.suggested,
                        }}
                        history={historyMap.get(`${row.vesselId}::${row.docType}`) ?? []}
                        canManage={canManage}
                        users={users}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          <span>
            Showing {filtered.length} of {lifecycleRows.length} {lifecycle === "active" ? "active" : lifecycle === "archived" ? "archived" : ""}{" "}
            certificate{filtered.length === 1 ? "" : "s"}
            {hasFilters ? " (filtered)" : ""}
          </span>
          <span className="text-slate-400">
            Files open through a short-lived signed link after your session is verified.
          </span>
        </div>
      </div>

      {!canManage ? (
        <p className="mt-3 text-xs text-slate-500">
          Your role has read access to the vault. Uploads, renewals and archiving are handled by Document Controllers,
          Fleet Managers and System Admins.
        </p>
      ) : null}
    </div>
  );
}
