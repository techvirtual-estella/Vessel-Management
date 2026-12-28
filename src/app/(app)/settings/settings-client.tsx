"use client";

import { useState, type FormEvent } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Send,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { runDigestNowAction, sendTestEmailAction, updateSettingsAction } from "@/actions/settings";
import {
  cancelRoleChangeRequestAction,
  changeOwnPasswordAction,
  createUserAction,
  decideRoleChangeAction,
  generatePasswordResetLinkAction,
  requestRoleChangeAction,
  updateOwnProfileAction,
  updateUserAction,
} from "@/actions/users";
import { Field } from "@/components/shared/field";
import { SelectNative } from "@/components/shared/select-native";
import { useAction } from "@/components/shared/use-action";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS, TEXT_SIZES } from "@/lib/constants";
import { formatDateTime } from "@/lib/dates";

/* -------------------------------------------------------------------------- */
/* Portal settings form                                                       */
/* -------------------------------------------------------------------------- */

export function SettingsForm({
  companyName,
  approvalThreshold,
  digestRecipients,
  expiryAlertDays,
}: {
  companyName: string;
  approvalThreshold: number;
  digestRecipients: string[];
  expiryAlertDays: number[];
}) {
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await run(() => updateSettingsAction(fd));
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field
          label="Company / fleet name"
          htmlFor="setting-company"
          required
          hint="Shown on the sidebar, reports and exports."
          className="sm:col-span-2"
        >
          <Input id="setting-company" name="companyName" defaultValue={companyName} required minLength={2} maxLength={120} />
        </Field>
        <Field
          label="High-value approval threshold (₱)"
          htmlFor="setting-threshold"
          required
          hint="Work orders at or above this estimate are flagged High-value for approvers."
        >
          <Input
            id="setting-threshold"
            name="approvalThreshold"
            type="number"
            step="1"
            min="0"
            defaultValue={approvalThreshold}
            required
          />
        </Field>
        <Field
          label="Expiry alert marks (days before expiry)"
          htmlFor="setting-alert-days"
          required
          hint="Comma-separated. Used for the digest buckets (default 90, 60, 30, 7)."
        >
          <Input id="setting-alert-days" name="expiryAlertDays" defaultValue={expiryAlertDays.join(", ")} required />
        </Field>
        <Field
          label="Digest recipients"
          htmlFor="setting-recipients"
          required
          hint="Comma-separated email addresses that receive the full daily digest. When SMTP is not configured the digest is logged to file only; each responsible user also gets a separate summary for their assigned items."
          className="sm:col-span-2"
        >
          <Textarea
            id="setting-recipients"
            name="digestRecipients"
            rows={2}
            defaultValue={digestRecipients.join(", ")}
            required
          />
        </Field>
      </div>
      <div className="flex items-center justify-end gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save settings
        </Button>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------- */
/* Run expiry digest now                                                      */
/* -------------------------------------------------------------------------- */

export function RunDigestButton() {
  const { busy, run } = useAction();
  return (
    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => run(() => runDigestNowAction())}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
      Run digest now
    </Button>
  );
}

/* -------------------------------------------------------------------------- */
/* SMTP test email                                                            */
/* -------------------------------------------------------------------------- */

export function TestEmailForm({
  configured,
  defaultRecipient,
}: {
  configured: boolean;
  defaultRecipient: string;
}) {
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured) return;
    const fd = new FormData(event.currentTarget);
    await run(() => sendTestEmailAction(fd));
  }

  return (
    <form onSubmit={onSubmit} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
      <div className="flex flex-wrap items-end gap-2.5">
        <Field label="Send a test email to" htmlFor="smtp-test-to" className="min-w-52 flex-1">
          <Input
            id="smtp-test-to"
            name="to"
            type="email"
            defaultValue={defaultRecipient}
            disabled={!configured}
            required
            placeholder="you@company.com"
          />
        </Field>
        <Button type="submit" variant="outline" disabled={!configured || busy} title={configured ? "Send test email" : "Email not configured"}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          Send test email
        </Button>
      </div>
      <p className="mt-2 text-[.75rem] text-slate-500">
        {configured
          ? "Sends a one-off SMTP test message from the portal and records it in the audit log."
          : "Email not configured — the test email button is disabled until SMTP_HOST, MAIL_FROM and credentials are set."}
      </p>
    </form>
  );
}

/* -------------------------------------------------------------------------- */
/* User create / edit                                                         */
/* -------------------------------------------------------------------------- */

export type UserRow = {
  id: string;
  name: string;
  email: string;
  department: string;
  role: string;
  active: boolean;
};

export function UserDialogButton({
  user,
  isSelf = false,
  variant = "default",
  size = "default",
  label,
}: {
  user?: UserRow;
  isSelf?: boolean;
  variant?: "default" | "outline" | "secondary";
  size?: "default" | "sm";
  label?: string;
}) {
  const editing = Boolean(user);
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState(user?.role ?? "TECHNICAL_SUPERINTENDENT");
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    if (user?.id) fd.set("id", user.id);
    await run(() => (editing ? updateUserAction(fd) : createUserAction(fd)), {
      onSuccess: () => setOpen(false),
    });
  }

  const roleKey = role as keyof typeof ROLE_DESCRIPTIONS;

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        {editing ? <Pencil className="size-3.5" /> : <Plus className="size-4" />}
        {label ?? (editing ? "Edit" : "Add user")}
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setRole(user?.role ?? "TECHNICAL_SUPERINTENDENT");
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${user?.name}` : "Invite a user"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Roles control what the user can change; every signed-in user can view all modules. Changes are written to the audit log."
                : "There is no public sign-up. Create the account here and share the initial password with the user securely — they can change it under Settings."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Full name" htmlFor="user-name" required>
                <Input
                  id="user-name"
                  name="name"
                  defaultValue={user?.name ?? ""}
                  placeholder="e.g. Engr. Maria Santos"
                  required
                  minLength={2}
                  maxLength={120}
                />
              </Field>
              <Field label="Department / title" htmlFor="user-department">
                <Input
                  id="user-department"
                  name="department"
                  defaultValue={user?.department ?? ""}
                  placeholder="e.g. Technical Department"
                  maxLength={120}
                />
              </Field>
              <Field
                label="Email address"
                htmlFor="user-email"
                required={!editing}
                hint={editing ? "Email is the sign-in identifier and cannot be changed here." : "Used to sign in. Invite-only — no self-registration."}
                className="sm:col-span-2"
              >
                {editing ? (
                  <>
                    <Input id="user-email" type="email" value={user?.email ?? ""} disabled readOnly className="bg-slate-50 text-slate-500" />
                    <input type="hidden" name="email" value={user?.email ?? ""} />
                  </>
                ) : (
                  <Input id="user-email" name="email" type="email" placeholder="name@company.com" required maxLength={160} autoComplete="off" />
                )}
              </Field>
              <Field
                label="Role"
                htmlFor="user-role"
                required
                hint={
                  isSelf
                    ? "You cannot change the role of your own account."
                    : roleKey in ROLE_DESCRIPTIONS
                      ? ROLE_DESCRIPTIONS[roleKey]
                      : undefined
                }
              >
                <SelectNative
                  id="user-role"
                  name={isSelf ? undefined : "role"}
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  disabled={isSelf}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </SelectNative>
                {isSelf ? <input type="hidden" name="role" value={user?.role ?? ""} /> : null}
              </Field>
              {editing ? (
                <Field
                  label="Account status"
                  htmlFor="user-active"
                  hint={isSelf ? "You cannot deactivate your own account." : "Deactivated users cannot sign in; their history is kept."}
                >
                  <SelectNative
                    id="user-active"
                    name={isSelf ? undefined : "active"}
                    defaultValue={user?.active ? "true" : "false"}
                    disabled={isSelf}
                  >
                    <option value="true">Active — can sign in</option>
                    <option value="false">Deactivated — sign-in blocked</option>
                  </SelectNative>
                  {isSelf ? <input type="hidden" name="active" value="true" /> : null}
                </Field>
              ) : (
                <div className="hidden sm:block" />
              )}
              <Field
                label={editing ? "Reset password (optional)" : "Initial password"}
                htmlFor="user-password"
                required={!editing}
                hint={
                  editing
                    ? "Leave blank to keep the current password. Minimum 8 characters."
                    : "Minimum 8 characters. Share it securely; the user can change it later."
                }
                className="sm:col-span-2"
              >
                <Input
                  id="user-password"
                  name={editing ? "newPassword" : "password"}
                  type="password"
                  placeholder={editing ? "Leave blank to keep current password" : "At least 8 characters"}
                  required={!editing}
                  minLength={8}
                  autoComplete="new-password"
                  maxLength={200}
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Create account"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin-generated password reset link                                        */
/* -------------------------------------------------------------------------- */

export function ResetLinkButton({
  userId,
  userName,
  active,
}: {
  userId: string;
  userName: string;
  active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, run } = useAction();

  async function generate() {
    const fd = new FormData();
    fd.set("id", userId);
    const result = await run(() => generatePasswordResetLinkAction(fd), {
      silent: true,
      onSuccess: (r) => {
        if (r.data) {
          setLink(r.data);
          setOpen(true);
        }
      },
    });
    if (result?.ok) toast.success("One-time reset link generated.");
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      toast.success("Reset link copied.");
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not copy — select the link and copy it manually.");
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={generate}
        disabled={busy || !active}
        title={active ? `Generate a one-time password reset link for ${userName}` : "Reactivate the user first"}
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Link2 className="size-3.5" />}
        Reset link
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setLink(null);
            setCopied(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Password reset link for {userName}</DialogTitle>
            <DialogDescription>
              This is a single-use link valid for 60 minutes. Copy it now and share it with the user through a secure
              channel — the full link is shown only once.
            </DialogDescription>
          </DialogHeader>
          {link ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={link.url}
                  aria-label="Password reset link"
                  className="font-mono text-xs"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button type="button" variant="outline" onClick={copy}>
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Expires {formatDateTime(link.expiresAt)}. Generating a newer link or the user requesting another reset
                invalidates this one.
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" onClick={() => setOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* My profile (name, email, job title, department, text size)                 */
/* -------------------------------------------------------------------------- */

export function ProfileForm({
  name,
  email,
  jobTitle,
  department,
  textSize,
}: {
  name: string;
  email: string;
  jobTitle: string;
  department: string;
  textSize: string;
}) {
  const { busy, run } = useAction();
  const [emailValue, setEmailValue] = useState(email);
  const emailChanged = emailValue.trim().toLowerCase() !== email.trim().toLowerCase();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await run(() => updateOwnProfileAction(fd));
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3.5">
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Full name" htmlFor="profile-name" required>
          <Input id="profile-name" name="name" defaultValue={name} required minLength={2} maxLength={120} />
        </Field>
        <Field
          label="Sign-in email address"
          htmlFor="profile-email"
          required
          hint="Used to sign in to the portal. Changing it requires your current password."
        >
          <Input
            id="profile-email"
            name="email"
            type="email"
            value={emailValue}
            onChange={(event) => setEmailValue(event.target.value)}
            required
            maxLength={160}
          />
        </Field>
        {emailChanged ? (
          <Field
            label="Current password"
            htmlFor="profile-current-password"
            required
            hint="Required to confirm the sign-in email change. When SMTP is configured, security notices are emailed to both the old and new address."
            className="sm:col-span-2"
          >
            <Input
              id="profile-current-password"
              name="currentPassword"
              type="password"
              required
              autoComplete="current-password"
            />
          </Field>
        ) : null}
        <Field label="Job title" htmlFor="profile-job-title">
          <Input
            id="profile-job-title"
            name="jobTitle"
            defaultValue={jobTitle}
            placeholder="e.g. Fleet Engineer"
            maxLength={120}
          />
        </Field>
        <Field label="Department" htmlFor="profile-department">
          <Input
            id="profile-department"
            name="department"
            defaultValue={department}
            placeholder="e.g. Technical Department"
            maxLength={120}
          />
        </Field>
        <Field
          label="Text size"
          htmlFor="profile-text-size"
          required
          hint="Reading preference for this account — saved to your profile and applied on every device you sign in from."
          className="sm:col-span-2"
        >
          <SelectNative id="profile-text-size" name="textSize" defaultValue={textSize}>
            {TEXT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size === "Small" ? "Small — compact" : size === "Large" ? "Large — extra readable" : "Normal — recommended"}
              </option>
            ))}
          </SelectNative>
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save profile
        </Button>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------- */
/* Role change request (non-privileged users) + withdraw                      */
/* -------------------------------------------------------------------------- */

export function RoleChangeRequestForm({ currentRole }: { currentRole: string }) {
  const { busy, run } = useAction();
  const options = ROLES.filter((role) => role !== currentRole);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    const result = await run(() => requestRoleChangeAction(fd), { onSuccess: () => form.reset() });
    if (result?.ok) form.reset();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field
        label="Requested role"
        htmlFor="role-request-role"
        required
        hint="An Executive or System Admin reviews the request in Settings → Users. Your permissions and guide update once approved."
      >
        <SelectNative id="role-request-role" name="requestedRole" defaultValue={options[0] ?? ""} required>
          {options.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </SelectNative>
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant="outline" size="sm" disabled={busy || options.length === 0}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <UserRound className="size-3.5" />}
          Request role change
        </Button>
      </div>
    </form>
  );
}

export function CancelRoleChangeButton({ requestId }: { requestId: string }) {
  const { busy, run } = useAction();

  async function onCancel() {
    const fd = new FormData();
    fd.set("id", requestId);
    await run(() => cancelRoleChangeRequestAction(fd));
  }

  return (
    <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
      Withdraw request
    </Button>
  );
}

/* -------------------------------------------------------------------------- */
/* Approve / reject role-change requests (Executive + System Admin)           */
/* -------------------------------------------------------------------------- */

export function RoleChangeDecisionButtons({ requestId }: { requestId: string }) {
  const { busy, run } = useAction();

  async function decide(decision: "APPROVE" | "REJECT") {
    const fd = new FormData();
    fd.set("id", requestId);
    fd.set("decision", decision);
    await run(() => decideRoleChangeAction(fd));
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <Button type="button" size="sm" onClick={() => decide("APPROVE")} disabled={busy}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
        Approve
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => decide("REJECT")} disabled={busy}>
        <X className="size-3.5" />
        Reject
      </Button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Change own password                                                        */
/* -------------------------------------------------------------------------- */

export function ChangePasswordForm() {
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    const result = await run(() => changeOwnPasswordAction(fd), {
      onSuccess: () => form.reset(),
    });
    if (result?.ok) form.reset();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3.5">
      <Field label="Current password" htmlFor="cp-current" required>
        <Input id="cp-current" name="currentPassword" type="password" required autoComplete="current-password" />
      </Field>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field label="New password" htmlFor="cp-new" required hint="At least 8 characters.">
          <Input id="cp-new" name="newPassword" type="password" required minLength={8} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password" htmlFor="cp-confirm" required>
          <Input id="cp-confirm" name="confirmPassword" type="password" required minLength={8} autoComplete="new-password" />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" variant="outline" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
          Update password
        </Button>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------- */
/* Copyable command block (backup instructions)                               */
/* -------------------------------------------------------------------------- */

export function CopyBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("Copied to clipboard.");
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not copy — select the text and copy manually.");
    }
  }

  return (
    <div className="group relative overflow-hidden rounded-lg border border-slate-800 bg-[#0b1a30]">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5">
        <span className="font-mono text-[.7188rem] tracking-wide text-slate-400 uppercase">{label ?? "PowerShell"}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[.75rem] font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="vp-scrollbar-thin overflow-x-auto px-3 py-2.5 font-mono text-[.7813rem] leading-relaxed text-slate-100">
        {code}
      </pre>
    </div>
  );
}
