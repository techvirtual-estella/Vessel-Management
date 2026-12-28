import Link from "next/link";
import {
  Anchor,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CloudSun,
  Droplets,
  FileCheck2,
  Fuel,
  KeyRound,
  Lock,
  Minus,
  Settings,
  ShieldCheck,
  Ship,
  UserCog,
  Wrench,
} from "lucide-react";
import { requireUser } from "@/lib/auth";
import { canApproveRoleChanges, PERMISSIONS, permissionsForRole, type Permission } from "@/lib/rbac";
import {
  ROLES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type RoleKey,
} from "@/lib/constants";
import { PageHeader } from "@/components/shared/page-header";
import { Pill } from "@/components/shared/badges";
import { cn } from "@/lib/utils";

export const metadata = { title: "User Guide" };
export const dynamic = "force-dynamic";

type ModuleGuide = {
  icon: typeof Ship;
  module: string;
  href: string;
  summary: string;
  steps: string[];
};

// One guide card per permission in rbac.ts — the page is generated from the
// same matrix that guards every server action, so it never drifts from reality.
const PERMISSION_GUIDE: Record<Permission, ModuleGuide> = {
  "vessels.manage": {
    icon: Ship,
    module: "Vessels",
    href: "/vessels",
    summary: "Register vessels, update particulars and change operational status.",
    steps: [
      "Open Vessels and choose Add vessel to register a new hull (IMO number is unique).",
      "Use Edit to keep status (In Service / Drydock / Standby / Under Repair) and particulars current.",
      "Open a vessel profile to see its certificates, equipment, work orders, NCRs, drills and OPEX in one place.",
      "Vessels with linked records cannot be deleted until those records are reassigned or removed.",
    ],
  },
  "certificates.manage": {
    icon: FileCheck2,
    module: "Certificate vault",
    href: "/certificates",
    summary: "Upload, renew, replace and archive statutory certificates.",
    steps: [
      "Open Certificates and choose Add certificate; attach a real PDF (magic bytes are checked).",
      "Only one active certificate per vessel and document type is allowed — use Renew / Replace to archive the old version.",
      "Expiry colours and the daily digest follow the same thresholds: Critical under 30 days, Expiring Soon up to 90 days.",
      "Assign a responsible owner so they receive assignment alerts and a daily digest summary of their certificates.",
      "Active certificates expiring within 90 days (or already expired) automatically create a renewal task in Tasks, one per certificate + expiry cycle. The task syncs the owner, due date and title; renewing, archiving or extending the certificate auto-closes it.",
      "Priority badges show urgency × importance automatically (from expiry date / severity); override either level manually when needed and filter by quadrant.",
      "Archived versions stay available from the certificate's history with their signed file link.",
    ],
  },
  "equipment.manage": {
    icon: Settings,
    module: "Equipment register",
    href: "/maintenance?tab=equipment",
    summary: "Maintain the asset register used to link defects and work orders.",
    steps: [
      "Open Defects & Maintenance → Equipment register and add main engines, auxiliaries, ramps, steering gear, LSA and FFE.",
      "Record running hours, last service date and serial numbers so services overdue by 180+ days are flagged.",
      "Link a work order to an asset when reporting a defect; deleting equipment clears that link (history is kept).",
    ],
  },
  "defects.manage": {
    icon: Wrench,
    module: "Defects & work orders",
    href: "/maintenance",
    summary: "Report defects, estimate cost and submit work orders for approval.",
    steps: [
      "Open Defects & Maintenance → Work orders and choose New work order.",
      "Fill in vessel, asset, severity, description, cost estimate and downtime; estimates at or above the approval threshold are flagged High-value.",
      "Submit the work order for approval, then track it through Reported → Pending Approval → In Progress → Closed.",
      "Optionally assign an owner and override urgency/importance (Auto / Low / Medium / High); quadrant badges and priority filters appear on the list.",
      "Withdrawn, rejected or closed work orders can be reopened if the defect recurs.",
    ],
  },
  "defects.approve": {
    icon: ShieldCheck,
    module: "Work order approvals",
    href: "/maintenance?status=PENDING_APPROVAL",
    summary: "Approve or reject submitted work orders and record the decision.",
    steps: [
      "Open the Pending approval filter on Defects & Maintenance (the dashboard also lists items awaiting your decision).",
      "Review the description, asset and cost estimate; High-value items are highlighted against the threshold.",
      "Approve to move the work order to In Progress, or Reject with a comment so the reporter can revise it.",
      "Every decision is recorded in the approval trail and the audit log.",
    ],
  },
  "audits.manage": {
    icon: ClipboardCheck,
    module: "Audits & NCRs",
    href: "/audits",
    summary: "Log audit findings, assign owners and track corrective actions with evidence.",
    steps: [
      "Open Audits & NCRs to see the monthly calendar (NCR due dates, drill schedule, certificate expiries and work orders).",
      "Create or edit NCRs with audit type, severity, owner, target closure date and root cause / corrective action.",
      "NCRs classify urgency × importance automatically; use the priority filter or override urgency/importance on the NCR form.",
      "Attach evidence files (PDF/JPG/PNG/WebP) as corrective actions complete.",
      "Close an NCR with closure notes once evidence is uploaded; reopen it if the finding recurs.",
    ],
  },
  "drills.manage": {
    icon: BookOpen,
    module: "Safety drills",
    href: "/audits?tab=drills",
    summary: "Log completed drills and keep the fleet readiness matrix current.",
    steps: [
      "Open Audits & NCRs → Safety drills and use Log drill (or the + button on a readiness matrix cell).",
      "Record vessel, drill type, completion date and remarks; the next scheduled date is calculated from the drill interval.",
      "Intervals: Fire and Abandon Ship every 30 days, Enclosed Space every 60 days, others every 90 days.",
      "Upcoming and past scheduled drills appear on the monthly calendar at the top of the Audits page.",
      "Due, overdue or missing drill cells show a one-click Convert to task button that adds the drill to the Tasks to-do list.",
    ],
  },
  "opex.manage": {
    icon: Fuel,
    module: "OPEX & Fuel",
    href: "/opex",
    summary: "Record fuel, repair, drydock, crew and other operating expenses.",
    steps: [
      "Open OPEX & Fuel to add entries with vessel, date, category, amount and optional liters.",
      "Use the charts and month filters to compare spend across vessels.",
      "Entries feed the OPEX KPIs and can be exported to CSV or PDF.",
    ],
  },
  "drydock.manage": {
    icon: Anchor,
    module: "Drydock jobs",
    href: "/drydock",
    summary:
      "Plan and track drydocking from a month overview, drill into a vessel's full-year week/day grid, and toggle between the pre-drydock plan and the actual drydock chart.",
    steps: [
      "Open Drydock for the month overview (planned light bars vs. actual solid bars), then select a vessel to open its full-year week/day grid; weeks start on Monday and day cells show the day plus weekday letter (e.g. 23 W).",
      "Schedule drydock creates a new job as a Draft pre-drydock plan. Every vessel has a Pre-drydock plan / Actual drydock toggle at the top of its drill-down.",
      "In the Pre-drydock plan view, add job orders (planned repair work items) in repair order with an estimated cost each. The table is a WBS view: Job, Contractor, Priority / Owner, Start, End, WorkingDays, Estimated cost and Status. Each job order can carry its own contractor, assigned owner, urgency/importance override and planned Start/End (blank dates follow the job's window); WorkingDays is auto-counted as Monday–Friday business days (inclusive) and is never stored. Job estimated and actual totals are summed automatically from the job orders.",
      "Submit the plan for Drydock Superintendent review. Until it is approved, the Drydock Superintendent, Fleet Manager and System Admin can still edit the job orders and plan details; edits made while the plan is Submitted are flagged with the amber \"rev\" tag for the reviewer. The Drydock Superintendent (Technical Superintendent) or a System Admin approves it or requests a revision with comments; edited items get a subtle amber highlight and a \"rev\" tag, and the header shows \"Revised by …\".",
      "Once approved, the plan is locked (actual progress, actual costs, status and actual dates can still be updated). A Fleet Manager, System Admin or the Drydock Superintendent can choose Revise plan to start a revision, edit the job orders and plan details, and resubmit; the revision only replaces the approved plan after the Drydock Superintendent or System Admin approves it again.",
      "Only a Fleet Manager or System Admin can set a job In Progress (moving the vessel to Drydock status). Completing, cancelling or deleting the last active job returns the vessel to In Service.",
      "In the Actual drydock view, record each job order's status, actual cost, Days Spent and % Done (entered by hand; % Done shows a small progress bar). A positive summed actual total is auto-posted to OPEX & Fuel as a Drydock entry and kept in sync on edit/delete. The WBS columns and progress also appear in the Drydock History breakdown and the per-vessel PDF export.",
      "Once a job is Completed — or all of its non-cancelled job orders are Completed — use Release Vessel to archive it in Drydock History (/drydock/history). If the job itself is still In Progress, releasing first marks it Completed (actual end today when blank). History is grouped by vessel with a full job-order breakdown and a per-vessel PDF executive report.",
      "Use the year, vessel and status filters; System Admins can access every drydock, job-order, review and release action.",
    ],
  },
  "bunkering.manage": {
    icon: Droplets,
    module: "Bunkering logs",
    href: "/bunkering",
    summary: "Record fuel purchases in metric tons with price per MT, supplier and BDN reference.",
    steps: [
      "Open Bunkering Logs and choose Record bunkering; enter vessel, date, port, grade, quantity (MT) and price per MT.",
      "Total cost is calculated automatically and a linked FUEL entry is posted to OPEX & Fuel.",
      "Editing or deleting a bunker entry updates or removes its OPEX FUEL entry so both stay in sync.",
      "Use period, vessel and grade filters; charts compare monthly spend and volume.",
    ],
  },
  "users.manage": {
    icon: UserCog,
    module: "Users & roles",
    href: "/settings",
    summary: "Create invite-only accounts, assign roles and reset passwords.",
    steps: [
      "Open Settings → Users & roles and choose Add user; share the initial password securely.",
      "Edit a user to change role, department, active status or reset the password.",
      "Choose Reset link on an active user to generate a single-use, 60-minute password recovery link; copy it and share it securely. This works even before SMTP email delivery is configured.",
      "Users can also change their own sign-in email and password under Settings → Account & security (changing email requires the current password).",
      "You cannot deactivate or change the role of your own account; at least one active System Admin must remain.",
      "Every change is written to the audit log.",
    ],
  },
  "settings.manage": {
    icon: KeyRound,
    module: "Portal settings & digest",
    href: "/settings",
    summary: "Configure company name, approval threshold, digest recipients and expiry marks.",
    steps: [
      "Open Settings → Portal settings to update the company name, High-value threshold and digest recipients.",
      "Set expiry alert marks as comma-separated days (default 90, 60, 30, 7).",
      "Run or review the daily expiry digest under Daily expiry digest; it is locked to one generated digest per portal day.",
      "The digest creates in-app notifications for assigned/overdue items and emails digest recipients plus each responsible owner (when SMTP is configured in .env; otherwise log-only and Settings shows Email not configured).",
      "When SMTP is configured, the login page's Forgot email or password? link can email a single-use 60-minute password reset link; before SMTP is configured, generate a one-time link under Users & roles instead.",
      "Changes take effect immediately everywhere and are recorded in the audit log.",
    ],
  },
};

const ROLE_TONES: Record<RoleKey, "violet" | "blue" | "teal" | "orange" | "yellow" | "slate"> = {
  SYSTEM_ADMIN: "violet",
  EXECUTIVE: "blue",
  FLEET_MANAGER: "teal",
  TECHNICAL_SUPERINTENDENT: "orange",
  SAFETY_COMPLIANCE: "yellow",
  DOCUMENT_CONTROLLER: "slate",
};

export default async function GuidePage() {
  const user = await requireUser();
  const roleKey = user.role as RoleKey;
  const roleLabel = ROLE_LABELS[roleKey] ?? user.role;
  const roleDescription = ROLE_DESCRIPTIONS[roleKey] ?? "";
  const myPermissions = permissionsForRole(roleKey);
  const permissionSet = new Set<Permission>(myPermissions);
  const canEdit = myPermissions.length > 0;
  const approver = canApproveRoleChanges(user.role);
  const readOnlyPermissions = PERMISSIONS.filter((p) => !permissionSet.has(p.key));

  return (
    <div>
      <PageHeader
        title="User Guide"
        description={`How the portal works for your role. This guide is generated from the live role-permission matrix, so it updates automatically whenever your role changes.`}
      />

      {/* Role summary */}
      <section className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">Signed in as {user.name}</h2>
              <Pill tone={ROLE_TONES[roleKey] ?? "slate"}>{roleLabel}</Pill>
            </div>
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-600">{roleDescription}</p>
            <p className="mt-2 text-xs text-slate-500">
              {user.jobTitle ? `${user.jobTitle}${user.department ? ` · ${user.department}` : ""} · ` : ""}
              {user.email}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
            <div className="font-semibold text-slate-800">
              {canEdit ? `${myPermissions.length} module${myPermissions.length === 1 ? "" : "s"} you can manage` : "Read-only role"}
            </div>
            <div className="mt-0.5">Every signed-in user can view all modules.</div>
          </div>
        </div>

        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 lg:grid-cols-5">
          <div className="flex items-start gap-2.5">
            <Check className="mt-0.5 size-4 shrink-0 text-teal-600" />
            <div>
              <div className="text-[.875rem] font-medium text-slate-800">Tasks &amp; priority</div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Any signed-in user can add to-dos on <strong className="font-medium text-slate-700">Tasks</strong> (2×2 urgency ×
                importance matrix). Certificates inside the 90-day renewal window auto-create a linked renewal task per expiry
                cycle. Edit/delete is limited to the creator, assignee, certificate manager (for renewal tasks) or System Admin.
                Priority badges and quadrant filters also appear on certificates, work orders, NCRs and drydock job orders.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-600" />
            <div>
              <div className="text-[.875rem] font-medium text-slate-800">Notifications</div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                The bell shows unread count and opens <strong className="font-medium text-slate-700">/notifications</strong>. You
                get an alert when assigned or reassigned, and the daily digest adds itemized alerts with links to each record.
                Mark items read individually or all at once.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <div>
              <div className="text-[.875rem] font-medium text-slate-800">Viewing</div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Dashboards, registers, exports and private files are readable by every signed-in role. File downloads
                are checked against the permission for that module.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-teal-600" />
            <div>
              <div className="text-[.875rem] font-medium text-slate-800">Making changes</div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Buttons for creating, editing, approving or deleting appear only when your role holds that module
                permission — and the same check is enforced on the server.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <UserCog className="mt-0.5 size-4 shrink-0 text-slate-500" />
            <div>
              <div className="text-[.875rem] font-medium text-slate-800">Changing your role</div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                {approver
                  ? "Executives and System Admins review role-change requests in Settings. Ask a System Admin to update your own role."
                  : "Open Settings → Account & security to request a role change. An Executive or System Admin approves or rejects it in Settings."}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <Settings className="mt-0.5 size-4 shrink-0 text-slate-500" />
            <div>
              <div className="text-[.875rem] font-medium text-slate-800">Reading size</div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                The portal uses larger, rem-based text so it stays readable. Choose Small / Normal / Large under Settings →
                Account &amp; security to scale the whole interface.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-3">
          <KeyRound className="mt-0.5 size-4 shrink-0 text-slate-500" />
          <div>
            <div className="text-[.875rem] font-medium text-slate-800">Email &amp; password recovery</div>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              Change your sign-in email, password and profile under Settings → Account &amp; security. Changing your
              sign-in email requires your current password and sends security notices to the old and new addresses when
              SMTP is configured. Use <strong className="font-medium text-slate-700">Forgot email or password?</strong> on
              the sign-in page for a single-use 60-minute reset link (emailed when SMTP is configured; otherwise ask a
              System Admin to generate one under Settings → Users &amp; roles). Forgotten email addresses are never listed
              publicly — ask your System Admin.
            </p>
          </div>
        </div>
      </section>

      {/* Portal-wide tools */}
      <section className="mt-5 rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <CloudSun className="size-[18px]" />
            </span>
            <div>
              <h2 className="text-[1rem] font-semibold text-slate-900">Weather map</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Available to every signed-in role. Open the dedicated{" "}
                <Link href="/weather" className="font-medium text-teal-700 hover:underline">
                  Weather
                </Link>{" "}
                section from the sidebar.
              </p>
            </div>
          </div>
          <Link
            href="/weather"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            Open Weather <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <ul className="mt-3 space-y-1.5">
          {[
            "The macro map shows the whole Philippines with a coarse Open-Meteo forecast model grid (2° cells), not live radar or satellite. Toggle the Wind, Rain or Waves layer and use the legend; use All / Luzon / Visayas / Mindanao to jump around the map.",
            "Pin a local forecast by clicking a port marker, searching/selecting a port, or turning on Pin a point and clicking anywhere on the map. The map zooms in and opens the local panel: side panel on desktop, bottom sheet on mobile.",
            "Local tabs: Live (current conditions, marine wave/swell data, pilot advisory chips), Hourly (48 hours at 3-hour steps) and 7-Day. Advisories are derived from forecast thresholds for planning only — always check PAGASA for official forecasts and warnings.",
            "The address bar is shareable: /weather?port=manila or /weather?lat=14.5995&lon=120.9842. Copy link copies the current view; Back to Philippines clears the pin and returns to the macro map.",
            "Weather is cached for 15 minutes, the scheduler warms the overview every 15 minutes, and the page auto-refreshes every 5 minutes while visible. Manual Refresh updates immediately; repeat clicks within 5 minutes show a cooldown message. If Open-Meteo is unavailable, the last cached forecast is shown with a Cached notice.",
            "OpenStreetMap map tiles need internet access in the browser; Open-Meteo data needs outbound HTTPS from the portal server. No API key is required.",
          ].map((step) => (
            <li key={step} className="flex items-start gap-2 text-[.8125rem] leading-relaxed text-slate-600">
              <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-slate-300" />
              <span>{step}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Modules you can manage */}
      <section className="mt-5">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-wide text-slate-800 uppercase">What you can manage</h2>
          <span className="text-xs text-slate-400">({myPermissions.length})</span>
        </div>

        {myPermissions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
            <div className="flex items-center gap-2 font-medium text-slate-800">
              <Lock className="size-4 text-slate-400" /> Read-only access
            </div>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-500">
              Your role can view every module and export registers, but cannot create or change records. If you need to
              manage a module, request a role change under Settings → Account &amp; security.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {myPermissions.map((permission) => {
              const info = PERMISSION_GUIDE[permission];
              const label = PERMISSIONS.find((p) => p.key === permission)?.label ?? permission;
              const Icon = info.icon;
              return (
                <article
                  key={permission}
                  className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                        <Icon className="size-[18px]" />
                      </span>
                      <div>
                        <h3 className="text-[1rem] font-semibold text-slate-900">{info.module}</h3>
                        <p className="mt-0.5 text-[.7813rem] font-medium text-teal-700">{label}</p>
                      </div>
                    </div>
                    <Link
                      href={info.href}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                    >
                      Open <ArrowRight className="size-3.5" />
                    </Link>
                  </div>
                  <p className="mt-3 text-[.8438rem] leading-relaxed text-slate-600">{info.summary}</p>
                  <ul className="mt-3 space-y-1.5">
                    {info.steps.map((step) => (
                      <li key={step} className="flex items-start gap-2 text-[.8125rem] leading-relaxed text-slate-600">
                        <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-slate-300" />
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Read-only modules */}
      {readOnlyPermissions.length > 0 ? (
        <section className="mt-5 rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2">
            <Lock className="size-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-900">Modules you can view but not change</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            You have read access to these modules. Creating, editing, approving or deleting is handled by roles holding
            the documented permission.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {readOnlyPermissions.map((perm) => {
              const info = PERMISSION_GUIDE[perm.key];
              return (
                <Link
                  key={perm.key}
                  href={info.href}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-xs transition-colors hover:border-slate-300 hover:bg-white"
                >
                  <span>
                    <span className="font-medium text-slate-800">{info.module}</span>
                    <span className="mt-0.5 block text-[.75rem] text-slate-500">{perm.label}</span>
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 text-slate-400" />
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Permission matrix for the signed-in role */}
      <section className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Your permission checklist</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Live view of the permission matrix for <strong className="font-medium text-slate-700">{roleLabel}</strong>.
            A role change approved by an Executive or System Admin regenerates this guide immediately.
          </p>
        </div>
        <div className="overflow-x-auto p-4">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[.75rem] font-semibold text-slate-500 uppercase">
                <th className="py-2.5 pr-3">Permission</th>
                <th className="px-1.5 py-2.5 text-center">{roleLabel}</th>
                <th className="py-2.5 pl-3">Where it applies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PERMISSIONS.map((perm) => {
                const allowed = permissionSet.has(perm.key);
                const info = PERMISSION_GUIDE[perm.key];
                return (
                  <tr key={perm.key}>
                    <td className="py-2.5 pr-3 text-[.8438rem] text-slate-700">{perm.label}</td>
                    <td className="px-1.5 py-2.5 text-center">
                      {allowed ? (
                        <Check className="mx-auto size-4 text-teal-600" aria-label="Allowed" />
                      ) : (
                        <Minus className="mx-auto size-4 text-slate-300" aria-label="Not allowed" />
                      )}
                    </td>
                    <td className="py-2.5 pl-3 text-xs text-slate-500">
                      <Link href={info.href} className="hover:text-teal-700 hover:underline">
                        {info.module}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Other roles */}
      <section className="mt-5 rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <h2 className="text-sm font-semibold text-slate-900">How the roles differ</h2>
        <p className="mt-1 text-xs text-slate-500">
          Useful when deciding which role to request or who to contact for a change.
        </p>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {ROLES.map((role) => (
            <div
              key={role}
              className={cn(
                "rounded-lg border px-3 py-2.5",
                role === roleKey ? "border-teal-300 bg-teal-50/50" : "border-slate-200 bg-slate-50/50",
              )}
            >
              <div className="flex items-center gap-2">
                <Pill tone={ROLE_TONES[role]}>{ROLE_LABELS[role]}</Pill>
                {role === roleKey ? <span className="text-[.7188rem] font-medium text-teal-700">Your role</span> : null}
              </div>
              <p className="mt-1.5 text-[.7813rem] leading-relaxed text-slate-600">{ROLE_DESCRIPTIONS[role]}</p>
              <p className="mt-1.5 text-[.75rem] text-slate-500">
                {permissionsForRole(role).length} of {PERMISSIONS.length} management permissions
              </p>
            </div>
          ))}
        </div>
      </section>

      <p className="mt-4 text-[.75rem] text-slate-400">
        Guide generated from rbac.ts for {roleLabel} · profile and role-change requests live under{" "}
        <Link href="/settings" className="text-teal-700 hover:underline">
          Settings
        </Link>
        .
      </p>
    </div>
  );
}
