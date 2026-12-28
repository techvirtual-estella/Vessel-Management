import type { ReactNode } from "react";
import {
  BellRing,
  Check,
  Clock,
  Database,
  HardDrive,
  KeyRound,
  Mail,
  Minus,
  ScrollText,
  Settings2,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";
import { getMailConfig } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can, canApproveRoleChanges, PERMISSIONS, permissionsForRole } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  normalizeTextSize,
  ROLES,
  ROLE_CHANGE_STATUS_LABELS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type RoleKey,
} from "@/lib/constants";
import { formatDateTime, timeAgo } from "@/lib/dates";
import { initials } from "@/lib/format";
import { Pill } from "@/components/shared/badges";
import { PageHeader } from "@/components/shared/page-header";
import {
  CancelRoleChangeButton,
  ChangePasswordForm,
  CopyBlock,
  ProfileForm,
  ResetLinkButton,
  RoleChangeDecisionButtons,
  RoleChangeRequestForm,
  RunDigestButton,
  SettingsForm,
  TestEmailForm,
  UserDialogButton,
} from "./settings-client";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

const ROLE_SHORT: Record<RoleKey, string> = {
  SYSTEM_ADMIN: "Admin",
  EXECUTIVE: "Exec",
  FLEET_MANAGER: "Fleet Mgr",
  TECHNICAL_SUPERINTENDENT: "Tech Supt",
  SAFETY_COMPLIANCE: "Safety",
  DOCUMENT_CONTROLLER: "Doc Ctrl",
};

const ROLE_TONES: Record<RoleKey, "violet" | "blue" | "teal" | "orange" | "yellow" | "slate"> = {
  SYSTEM_ADMIN: "violet",
  EXECUTIVE: "blue",
  FLEET_MANAGER: "teal",
  TECHNICAL_SUPERINTENDENT: "orange",
  SAFETY_COMPLIANCE: "yellow",
  DOCUMENT_CONTROLLER: "slate",
};

const card = "rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
const cardHeader = "flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5";

function SectionTitle({
  icon,
  title,
  subtitle,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
        {icon}
      </span>
      <div>
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
      </div>
    </div>
  );
}

export default async function SettingsPage() {
  const user = await requireUser();
  const settings = await getSettings();
  const mailConfig = getMailConfig();

  const canManageUsers = can(user.role, "users.manage");
  const canManageSettings = can(user.role, "settings.manage");
  const canApprove = canApproveRoleChanges(user.role);

  // Any signed-in user may open Settings: profile and password are always
  // available, while admin sections render only with the matching permission.

  const [users, digestRuns, pendingRoleRequests, recentRoleRequests, myRoleRequests] = await Promise.all([
    canManageUsers
      ? prisma.user.findMany({
          select: {
            id: true,
            name: true,
            email: true,
            jobTitle: true,
            department: true,
            role: true,
            active: true,
            createdAt: true,
          },
          orderBy: [{ active: "desc" }, { name: "asc" }],
        })
      : Promise.resolve([]),
    canManageSettings
      ? prisma.digestRun.findMany({
          orderBy: { ranAt: "desc" },
          take: 8,
        })
      : Promise.resolve([]),
    canApprove
      ? prisma.roleChangeRequest.findMany({
          where: { status: "PENDING" },
          include: {
            user: { select: { id: true, name: true, email: true, role: true } },
            requestedBy: { select: { name: true } },
          },
          orderBy: { requestedAt: "asc" },
        })
      : Promise.resolve([]),
    canApprove
      ? prisma.roleChangeRequest.findMany({
          where: { status: { in: ["APPROVED", "REJECTED"] } },
          include: {
            user: { select: { name: true } },
            approvedBy: { select: { name: true } },
          },
          orderBy: { approvedAt: "desc" },
          take: 5,
        })
      : Promise.resolve([]),
    prisma.roleChangeRequest.findMany({
      where: { userId: user.id },
      orderBy: { requestedAt: "desc" },
      take: 3,
    }),
  ]);

  const latestRun = digestRuns[0] ?? null;
  const previousRuns = digestRuns.slice(1);
  const activeUsers = users.filter((u) => u.active).length;
  const myPermissions = permissionsForRole(user.role as RoleKey);
  const myRoleKey = user.role as RoleKey;
  const myPendingRequest = myRoleRequests.find((r) => r.status === "PENDING") ?? null;
  const myLastRequest = myRoleRequests[0] ?? null;
  const myTextSize = normalizeTextSize(user.textSize);

  const backupCommand = [
    "# Run from the project folder (C:\\Users\\estel\\vessel-portal)",
    "powershell -ExecutionPolicy Bypass -File scripts\\backup.ps1",
    "",
    "# Creates backups\\db_<timestamp>.dump (pg_dump custom format) plus",
    "# backups\\storage_<timestamp>.zip and backups\\logs_<timestamp>.zip.",
    "# Keeps 14 days by default; copy the backups folder off this PC regularly.",
  ].join("\n");

  const manualBackupCommand = [
    "New-Item -ItemType Directory -Force backups | Out-Null",
    "docker exec vessel-portal-db pg_dump -U vessel -d vessel_portal -F c -f /tmp/vessel_portal.dump",
    "docker cp vessel-portal-db:/tmp/vessel_portal.dump backups\\db_$(Get-Date -Format yyyyMMdd_HHmmss).dump",
    "Compress-Archive -Path storage,logs -DestinationPath backups\\files_$(Get-Date -Format yyyyMMdd_HHmmss).zip",
  ].join("\n");

  const restoreCommand = [
    "# Stop the app, restore the database dump, then restore private files",
    "powershell -ExecutionPolicy Bypass -File scripts\\restore.ps1 `",
    "  -DbDump backups\\db_20261222_080000.dump `",
    "  -StorageZip backups\\storage_20261222_080000.zip",
  ].join("\n");

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Portal configuration, team access and roles, the daily expiry digest, and backup guidance."
      />

      <div className="grid gap-5 xl:grid-cols-3">
        {/* ------------------------------------------------------------------ */}
        {/* Left / main column                                                  */}
        {/* ------------------------------------------------------------------ */}
        <div className="space-y-5 xl:col-span-2">
          {canManageSettings ? (
            <section className={card}>
              <div className={cardHeader}>
                <SectionTitle
                  icon={<Settings2 className="size-4" />}
                  title="Portal settings"
                  subtitle="Company name, approval threshold and expiry digest content"
                />
              </div>
              <div className="p-5">
                <SettingsForm
                  companyName={settings.companyName}
                  approvalThreshold={settings.approvalThreshold}
                  digestRecipients={settings.digestRecipients}
                  expiryAlertDays={settings.expiryAlertDays}
                />
                <p className="mt-3 text-[.75rem] text-slate-400">
                  Saved changes take effect immediately across the portal and are recorded in the audit log.
                </p>
              </div>
            </section>
          ) : null}

          {canApprove ? (
            <section className={card}>
              <div className={cardHeader}>
                <SectionTitle
                  icon={<UserCog className="size-4" />}
                  title="Role change requests"
                  subtitle={`Approval queue · ${pendingRoleRequests.length} pending · Executives and System Admins review here`}
                />
              </div>
              {pendingRoleRequests.length === 0 ? (
                <div className="px-5 py-4 text-xs text-slate-500">
                  No role change requests are waiting for approval. Requests submitted by users under Settings → My
                  profile appear here.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {pendingRoleRequests.map((request) => {
                    const currentRole = request.user.role as RoleKey;
                    const requestedRole = request.requestedRole as RoleKey;
                    return (
                      <li
                        key={request.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[.875rem] font-medium text-slate-800">
                            {request.user.name}
                            <span className="font-normal text-slate-400">·</span>
                            <Pill tone={ROLE_TONES[currentRole] ?? "slate"}>{ROLE_LABELS[currentRole] ?? request.user.role}</Pill>
                            <span aria-hidden className="text-slate-400">→</span>
                            <Pill tone={ROLE_TONES[requestedRole] ?? "slate"}>{ROLE_LABELS[requestedRole] ?? request.requestedRole}</Pill>
                            {request.requestedRole === "SYSTEM_ADMIN" ? (
                              <span className="text-[.7188rem] font-medium text-amber-700">System Admin approval only</span>
                            ) : null}
                          </div>
                          <div className="mt-1 text-xs text-slate-500">
                            {request.user.email} · requested {formatDateTime(request.requestedAt)}
                            {request.requestedById !== request.userId ? ` by ${request.requestedBy.name}` : ""}
                          </div>
                        </div>
                        <RoleChangeDecisionButtons requestId={request.id} />
                      </li>
                    );
                  })}
                </ul>
              )}
              {recentRoleRequests.length > 0 ? (
                <div className="border-t border-slate-100 px-5 py-3">
                  <div className="mb-1.5 text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                    Recently decided
                  </div>
                  <ul className="space-y-1.5">
                    {recentRoleRequests.map((request) => (
                      <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600">
                          {request.user.name} → {ROLE_LABELS[request.requestedRole as RoleKey] ?? request.requestedRole}
                        </span>
                        <span className="flex items-center gap-2 text-slate-500">
                          <Pill tone={request.status === "APPROVED" ? "green" : "red"}>
                            {ROLE_CHANGE_STATUS_LABELS[request.status as "APPROVED" | "REJECTED"]}
                          </Pill>
                          <span>
                            {request.approvedBy?.name ?? "—"}
                            {request.approvedAt ? ` · ${formatDateTime(request.approvedAt)}` : ""}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="border-t border-slate-100 px-5 py-2.5 text-[.75rem] text-slate-400">
                Approving updates the user&apos;s role immediately — their permissions, sidebar and User Guide follow
                the new role. Changes to System Admin can only be approved by a System Admin.
              </div>
            </section>
          ) : null}

          {canManageUsers ? (
            <section className={card}>
              <div className={cardHeader}>
                <SectionTitle
                  icon={<Users className="size-4" />}
                  title="Users & roles"
                  subtitle={`Invite-only accounts · ${activeUsers} active of ${users.length} total`}
                />
                <UserDialogButton />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                      <th className="px-5 py-3">User</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Access</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u) => {
                      const isSelf = u.id === user.id;
                      const roleKey = u.role as RoleKey;
                      const permCount = permissionsForRole(roleKey).length;
                      return (
                        <tr key={u.id} className="align-top transition-colors hover:bg-slate-50/60">
                          <td className="px-5 py-3.5">
                            <div className="flex items-start gap-2.5">
                              <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-[#0c2140] text-[.75rem] font-semibold text-teal-200">
                                {initials(u.name)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 text-[.875rem] font-medium text-slate-800">
                                  {u.name}
                                  {isSelf ? <Pill tone="teal">You</Pill> : null}
                                </div>
                                <div className="mt-0.5 text-xs text-slate-500">{u.email}</div>
                                {u.jobTitle || u.department ? (
                                  <div className="mt-0.5 text-[.75rem] text-slate-400">
                                    {[u.jobTitle, u.department].filter(Boolean).join(" · ")}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <Pill tone={ROLE_TONES[roleKey] ?? "slate"}>{ROLE_LABELS[roleKey] ?? u.role}</Pill>
                          </td>
                          <td className="px-4 py-3.5">
                            {u.active ? (
                              <Pill tone="green" dot>
                                Active
                              </Pill>
                            ) : (
                              <Pill tone="red" dot>
                                Deactivated
                              </Pill>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="text-xs font-medium text-slate-700">
                              {roleKey === "SYSTEM_ADMIN" ? "Full access" : "Read all"}
                            </div>
                            <div className="mt-0.5 text-[.75rem] text-slate-500">
                              {permCount === PERMISSIONS.length
                                ? `All ${permCount} permissions`
                                : `+ ${permCount} permission${permCount === 1 ? "" : "s"}`}
                            </div>
                          </td>
                          <td className="px-5 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <ResetLinkButton userId={u.id} userName={u.name} active={u.active} />
                              <UserDialogButton
                                variant="outline"
                                size="sm"
                                label="Edit"
                                isSelf={isSelf}
                                user={{
                                  id: u.id,
                                  name: u.name,
                                  email: u.email,
                                  department: u.department ?? "",
                                  role: u.role,
                                  active: u.active,
                                }}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-slate-100 px-5 py-2.5 text-[.75rem] text-slate-400">
                There is no public sign-up. Users are created here by a System Admin. Use <strong
                  className="font-medium text-slate-500"
                >
                  Reset link
                </strong>{" "}
                to generate a single-use 60-minute password recovery link and share it securely (works even before
                SMTP is configured). You cannot deactivate or change the role of your own account, and at least one
                active System Admin must always remain.
              </div>
            </section>
          ) : null}

          <section className={card}>
            <div className={cardHeader}>
              <SectionTitle
                icon={<ShieldCheck className="size-4" />}
                title="Role permission matrix"
                subtitle="All signed-in users can view every module; roles below control who can make changes"
              />
            </div>
            <div className="overflow-x-auto p-4">
              <table className="w-full min-w-[680px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[.75rem] font-semibold text-slate-500 uppercase">
                    <th className="py-2.5 pr-3">Permission</th>
                    {ROLES.map((role) => (
                      <th key={role} className="px-1.5 py-2.5 text-center" title={ROLE_LABELS[role]}>
                        <span className={role === myRoleKey ? "text-teal-700" : ""}>{ROLE_SHORT[role]}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {PERMISSIONS.map((perm) => (
                    <tr key={perm.key}>
                      <td className="py-2.5 pr-3 text-[.8438rem] text-slate-700">{perm.label}</td>
                      {ROLES.map((role) => {
                        const allowed = permissionsForRole(role).includes(perm.key);
                        return (
                          <td key={role} className="px-1.5 py-2.5 text-center">
                            {allowed ? (
                              <Check className="mx-auto size-4 text-teal-600" aria-label="Allowed" />
                            ) : (
                              <Minus className="mx-auto size-4 text-slate-300" aria-label="Not allowed" />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-100 px-5 py-3.5">
              <div className="grid gap-2.5 sm:grid-cols-2">
                {ROLES.map((role) => (
                  <div key={role} className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Pill tone={ROLE_TONES[role]}>{ROLE_LABELS[role]}</Pill>
                    </div>
                    <p className="mt-1.5 text-[.7813rem] leading-relaxed text-slate-600">{ROLE_DESCRIPTIONS[role]}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* Right column                                                        */}
        {/* ------------------------------------------------------------------ */}
        <div className="space-y-5">
          {/* My profile + password */}
          <section className={card}>
            <div className={cardHeader}>
              <SectionTitle
                icon={<KeyRound className="size-4" />}
                title="Account & security"
                subtitle="Profile, sign-in email, reading preference, role and password"
              />
            </div>
            <div className="p-5">
              <div className="flex items-start gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#0c2140] text-sm font-semibold text-teal-200">
                  {initials(user.name)}
                </div>
                <div className="min-w-0">
                  <div className="text-[1rem] font-semibold text-slate-900">{user.name}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{user.email}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Pill tone={ROLE_TONES[myRoleKey] ?? "slate"}>{ROLE_LABELS[myRoleKey] ?? user.role}</Pill>
                    {user.jobTitle ? <span className="text-[.7813rem] text-slate-500">{user.jobTitle}</span> : null}
                    {user.department ? <span className="text-[.7813rem] text-slate-500">· {user.department}</span> : null}
                  </div>
                </div>
              </div>

              <div className="mt-5 border-t border-slate-100 pt-4">
                <h3 className="mb-3 text-[.875rem] font-semibold text-slate-800">Profile &amp; sign-in email</h3>
                <ProfileForm
                  key={user.email}
                  name={user.name}
                  email={user.email}
                  jobTitle={user.jobTitle ?? ""}
                  department={user.department ?? ""}
                  textSize={myTextSize}
                />
              </div>

              <div className="mt-5 border-t border-slate-100 pt-4">
                <h3 className="mb-2 text-[.875rem] font-semibold text-slate-800">Role &amp; access</h3>
                {myPendingRequest ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900">
                    <div className="font-medium">
                      Requested role: {ROLE_LABELS[myPendingRequest.requestedRole as RoleKey] ?? myPendingRequest.requestedRole}
                    </div>
                    <div className="mt-0.5 text-[.7813rem]">
                      Submitted {formatDateTime(myPendingRequest.requestedAt)} — awaiting approval by an Executive or
                      System Admin.
                    </div>
                    <div className="mt-2">
                      <CancelRoleChangeButton requestId={myPendingRequest.id} />
                    </div>
                  </div>
                ) : canApprove ? (
                  <p className="text-xs leading-relaxed text-slate-500">
                    Executives and System Admins review role-change requests above and manage roles directly under
                    Users &amp; roles. Ask a System Admin if your own role needs updating.
                  </p>
                ) : (
                  <RoleChangeRequestForm currentRole={user.role} />
                )}
                {!myPendingRequest && myLastRequest ? (
                  <p className="mt-2 text-[.7813rem] text-slate-500">
                    Last request: {ROLE_LABELS[myLastRequest.requestedRole as RoleKey] ?? myLastRequest.requestedRole} —{" "}
                    {ROLE_CHANGE_STATUS_LABELS[myLastRequest.status]} · {formatDateTime(myLastRequest.approvedAt ?? myLastRequest.requestedAt)}
                  </p>
                ) : null}
              </div>

              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5">
                <div className="text-[.7188rem] font-semibold tracking-[0.08em] text-slate-400 uppercase">
                  Your permissions
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {myPermissions.length === 0 ? (
                    <span className="text-xs text-slate-500">Read-only access</span>
                  ) : (
                    myPermissions.map((perm) => (
                      <span
                        key={perm}
                        className="inline-flex items-center rounded-md bg-white px-1.5 py-0.5 text-[.75rem] font-medium text-slate-700 ring-1 ring-slate-200"
                      >
                        {PERMISSIONS.find((p) => p.key === perm)?.label ?? perm}
                      </span>
                    ))
                  )}
                </div>
                {!canManageUsers && !canManageSettings ? (
                  <p className="mt-2 text-[.75rem] text-slate-500">All signed-in roles can view every module.</p>
                ) : null}
              </div>

              <div className="mt-5 border-t border-slate-100 pt-4">
                <h3 className="mb-3 text-[.875rem] font-semibold text-slate-800">Change password</h3>
                <ChangePasswordForm />
              </div>
            </div>
          </section>

          {/* Email delivery (SMTP) */}
          {canManageSettings ? (
            <section className={card}>
              <div className={cardHeader}>
                <SectionTitle
                  icon={<Mail className="size-4" />}
                  title="Email delivery (SMTP)"
                  subtitle="Daily digest emails and per-user assignment summaries"
                />
                <Pill tone={mailConfig.configured ? "green" : "yellow"} dot>
                  {mailConfig.configured ? "SMTP configured" : "Email not configured"}
                </Pill>
              </div>
              <div className="space-y-3.5 p-5 text-xs leading-relaxed text-slate-600">
                {mailConfig.configured ? (
                  <p>
                    Outgoing mail is configured through <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">.env</code>{" "}
                    (<strong className="font-medium text-slate-800">{mailConfig.host}:{mailConfig.port}</strong>
                    {mailConfig.secure ? " · TLS/SSL" : ""}, from <strong className="font-medium text-slate-800">{mailConfig.from}</strong>
                    ). Change credentials in <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">.env</code> and restart the app — no code or migration changes are needed.
                  </p>
                ) : (
                  <>
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-amber-900">
                      <div className="font-medium">Email not configured</div>
                      <div className="mt-0.5 text-[.7813rem]">
                        Set {mailConfig.missing.length > 0 ? mailConfig.missing.join(", ") : "SMTP_HOST and MAIL_FROM"} in{" "}
                        <code className="rounded bg-white/70 px-1 font-mono text-[.7188rem]">.env</code> and restart the app. Until then the digest is logged to file, in-app notifications still work, and email delivery is recorded as SKIPPED.
                      </div>
                    </div>
                    <p>
                      Required variables: <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">SMTP_HOST</code>,{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">SMTP_PORT</code> (default 587),{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">SMTP_SECURE</code> (true/false),{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">SMTP_USER</code>,{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">SMTP_PASS</code>,{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">MAIL_FROM</code> and{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">APP_URL</code>.
                    </p>
                  </>
                )}
                <TestEmailForm configured={mailConfig.configured} defaultRecipient={user.email} />
              </div>
            </section>
          ) : null}

          {/* Daily expiry digest */}
          {canManageSettings ? (
            <section className={card}>
              <div className={cardHeader}>
                <SectionTitle
                  icon={<BellRing className="size-4" />}
                  title="Daily expiry digest"
                  subtitle="Automatic certificate expiry summary"
                />
                <RunDigestButton />
              </div>
              <div className="space-y-3.5 p-5">
                <div className="grid gap-2 text-xs">
                  <div className="flex items-start gap-2 text-slate-600">
                    <Clock className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                    <span>
                      Runs <strong className="font-medium text-slate-800">daily at 08:00 AM (Asia/Manila)</strong> inside
                      the portal server process, and on demand with <em>Run digest now</em>.
                    </span>
                  </div>
                  <div className="flex items-start gap-2 text-slate-600">
                    <ScrollText className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                    <span>
                      Every run is appended to <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">logs/expiry-digest.log</code>{" "}
                      and stored in the portal.{" "}
                      {mailConfig.configured ? (
                        <>
                          The full digest is <strong className="font-medium text-slate-800">emailed to the configured recipients</strong>,
                          and each responsible user gets one summary email for their assigned items.
                        </>
                      ) : (
                        <>
                          Delivery is <strong className="font-medium text-slate-800">Email not configured</strong> (log-only
                          fallback) — configure SMTP above to start sending without code changes.
                        </>
                      )}{" "}
                      In-app notifications are always created for each responsible user&apos;s items.
                    </span>
                  </div>
                  <div className="flex items-start gap-2 text-slate-600">
                    <BellRing className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                    <span>
                      Alert marks:{" "}
                      <strong className="font-medium text-slate-800">{settings.expiryAlertDays.join(" / ")} days</strong>{" "}
                      before expiry, plus already-expired certificates, overdue NCRs and pending work-order approvals.
                    </span>
                  </div>
                </div>

                {latestRun ? (
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                        Latest digest
                      </div>
                      <div className="text-[.75rem] text-slate-500">
                        {formatDateTime(latestRun.ranAt)} ({timeAgo(latestRun.ranAt)}) ·{" "}
                        {latestRun.trigger === "cron" ? "Scheduled" : latestRun.trigger.replace(/^manual/, "Manual")} ·{" "}
                        {latestRun.matchedCount} cert{latestRun.matchedCount === 1 ? "" : "s"} flagged ·{" "}
                        <span
                          className={
                            latestRun.emailStatus === "SENT"
                              ? "font-medium text-emerald-700"
                              : latestRun.emailStatus === "FAILED"
                                ? "font-medium text-red-600"
                                : "font-medium text-slate-500"
                          }
                          title={latestRun.emailError ?? undefined}
                        >
                          Email {latestRun.emailStatus}
                        </span>{" "}
                        · {latestRun.notifiedCount} in-app notification{latestRun.notifiedCount === 1 ? "" : "s"}
                      </div>
                    </div>
                    {latestRun.emailStatus === "FAILED" && latestRun.emailError ? (
                      <div className="mb-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-[.7813rem] text-red-700">
                        Email delivery failed: {latestRun.emailError}. The digest and in-app notifications were still saved.
                      </div>
                    ) : null}
                    <pre className="vp-scrollbar-thin max-h-[320px] overflow-auto rounded-lg border border-slate-800 bg-[#0b1a30] p-3.5 font-mono text-[.75rem] leading-relaxed whitespace-pre-wrap text-slate-100">
                      {latestRun.body}
                    </pre>
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-3.5 py-4 text-xs text-slate-500">
                    No digest has been generated yet. It runs automatically at 08:00 AM Asia/Manila while the portal is
                    running, or click <em>Run digest now</em> to generate the first one.
                  </div>
                )}

                {previousRuns.length > 0 ? (
                  <div>
                    <div className="mb-1.5 text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                      Earlier runs
                    </div>
                    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {previousRuns.map((run) => (
                        <li key={run.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <span className="text-slate-600 tabular-nums">{formatDateTime(run.ranAt)}</span>
                          <span className="text-slate-500">
                            {run.trigger === "cron" ? "Scheduled" : run.trigger.replace(/^manual/, "Manual")}
                          </span>
                          <span className="font-medium text-slate-700">
                            {run.matchedCount} certificate{run.matchedCount === 1 ? "" : "s"} flagged · Email {run.emailStatus}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Backup & restore */}
          <section className={card}>
            <div className={cardHeader}>
              <SectionTitle
                icon={<Database className="size-4" />}
                title="Backup &amp; restore"
                subtitle="What to back up from this PC and how to bring it back"
              />
            </div>
            <div className="space-y-4 p-5 text-xs leading-relaxed text-slate-600">
              <div>
                <div className="mb-1.5 text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                  1 · What to protect
                </div>
                <ul className="space-y-1.5">
                  <li className="flex items-start gap-2">
                    <Database className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                    <span>
                      <strong className="font-medium text-slate-800">PostgreSQL database</strong> in the{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">vessel-portal-db</code>{" "}
                      container (users, vessels, certificates metadata, work orders, NCRs, drills, OPEX, audit log).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <HardDrive className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                    <span>
                      <strong className="font-medium text-slate-800">Private file storage</strong> — the{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">storage</code> folder in the
                      project (certificate PDFs and NCR evidence; bind-mounted, never public).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <ScrollText className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                    <span>
                      <strong className="font-medium text-slate-800">Digest log</strong> — the{" "}
                      <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">logs</code> folder.
                    </span>
                  </li>
                </ul>
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[.7813rem] text-amber-900">
                  Keep a copy of <code className="rounded bg-white/70 px-1 font-mono text-[.7188rem]">.env</code>{" "}
                  (session and file-signing secrets, database password) in a password manager — separately from the data
                  backups. Without the same <code className="rounded bg-white/70 px-1 font-mono text-[.7188rem]">FILE_SIGNING_SECRET</code>{" "}
                  and <code className="rounded bg-white/70 px-1 font-mono text-[.7188rem]">AUTH_SECRET</code>, old files
                  and sessions cannot be used (files remain restorable, sessions require a fresh sign-in).
                </p>
              </div>

              <div>
                <div className="mb-1.5 text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                  2 · Run the backup script (recommended)
                </div>
                <CopyBlock code={backupCommand} />
                <p className="mt-2 text-[.7813rem] text-slate-500">
                  Run it daily with Windows Task Scheduler if you want automatic backups, and copy the{" "}
                  <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">backups</code> folder to a USB
                  drive or cloud storage — a backup on the same disk does not survive disk failure. The digest and
                  audit log continue to work while the backup runs.
                </p>
              </div>

              <div>
                <details className="group">
                  <summary className="cursor-pointer text-[.8125rem] font-medium text-teal-700 select-none hover:underline">
                    Manual backup commands (without the script)
                  </summary>
                  <div className="mt-2 space-y-2">
                    <CopyBlock code={manualBackupCommand} />
                  </div>
                </details>
              </div>

              <div>
                <div className="mb-1.5 text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                  3 · Restore
                </div>
                <CopyBlock code={restoreCommand} />
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-[.7813rem] text-slate-500">
                  <li>The restore script stops the app container so no one writes during the restore.</li>
                  <li>
                    It recreates the <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">vessel_portal</code>{" "}
                    database and loads the dump with <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">pg_restore</code>. If a
                    storage zip is given, the <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">storage</code> folder is replaced
                    (the previous folder is kept as{" "}
                    <code className="rounded bg-slate-100 px-1 font-mono text-[.7188rem]">storage.before-restore-&lt;timestamp&gt;</code>), then the
                    app is started again.
                  </li>
                  <li>
                    Sign in and spot-check: Dashboard KPIs, a certificate PDF, and the Audit Log. Test a restore on a
                    spare PC or copy at least once a quarter.
                  </li>
                </ol>
              </div>
            </div>
          </section>

          {!canManageUsers && !canManageSettings ? (
            <p className="px-1 text-[.75rem] text-slate-400">
              Portal settings, user accounts, role assignments and the expiry digest are managed by System Admins.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
