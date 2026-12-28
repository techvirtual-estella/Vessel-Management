import { redirect } from "next/navigation";
import { Anchor, ClipboardCheck, FileCheck2, ShieldCheck, Wrench } from "lucide-react";
import { LoginForm, type DemoAccount } from "@/components/login-form";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

const DEMO_ACCOUNTS: DemoAccount[] = [
  { role: "System Admin", email: "admin@vesselportal.local" },
  { role: "Executive", email: "executive@vesselportal.local" },
  { role: "Fleet Manager", email: "fleetmanager@vesselportal.local" },
  { role: "Technical Superintendent", email: "superintendent@vesselportal.local" },
  { role: "Safety / Compliance", email: "compliance@vesselportal.local" },
  { role: "Document Controller", email: "documents@vesselportal.local" },
];
const DEMO_PASSWORD = "Vessel@2026";

const FEATURES = [
  { icon: FileCheck2, title: "Compliance vault", text: "Certificates with 90/60/30/7-day expiry tracking and full version history." },
  { icon: Wrench, title: "Defects & work orders", text: "One-click approvals, cost estimates and downtime tracking." },
  { icon: ClipboardCheck, title: "Audits, NCRs & drills", text: "CAPA closure with photo evidence and a drill-readiness matrix." },
  { icon: ShieldCheck, title: "Accountability by design", text: "Role-based access, private files and a complete audit trail." },
];

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  const showDemo = process.env.SHOW_DEMO_HINTS === "true";

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.08fr_1fr]">
      {/* Brand panel */}
      <div className="vp-grid-bg relative hidden flex-col justify-between overflow-hidden bg-[#0b1f3a] p-10 text-white lg:flex xl:p-14">
        <div
          className="pointer-events-none absolute -top-40 -right-32 size-[520px] rounded-full opacity-40 blur-3xl"
          style={{ background: "radial-gradient(circle, #0ea5b7 0%, transparent 65%)" }}
        />
        <div
          className="pointer-events-none absolute -bottom-48 -left-24 size-[420px] rounded-full opacity-30 blur-3xl"
          style={{ background: "radial-gradient(circle, #3b82f6 0%, transparent 65%)" }}
        />

        <div className="relative flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-teal-400 text-[#0b1f3a] shadow-lg shadow-teal-500/20">
            <Anchor className="size-6" />
          </div>
          <div>
            <div className="text-lg font-semibold tracking-tight">VesselPortal</div>
            <div className="text-[.75rem] font-medium tracking-[0.18em] text-sky-200/60 uppercase">
              Executive Vessel Management
            </div>
          </div>
        </div>

        <div className="relative max-w-xl">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-teal-200 ring-1 ring-white/10">
            <span className="size-1.5 rounded-full bg-teal-300" />
            Domestic RORO &amp; passenger ferry operations
          </div>
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight xl:text-5xl">
            Fleet compliance,
            <br />
            one command view.
          </h1>
          <p className="mt-5 max-w-lg text-[1.0625rem] leading-relaxed text-sky-100/70">
            Shore-side management for certificates, maintenance, safety audits and operating cost — built so
            executives see exceptions before they become incidents.
          </p>

          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                <f.icon className="mb-2 size-5 text-teal-300" />
                <div className="text-sm font-medium">{f.title}</div>
                <div className="mt-1 text-xs leading-relaxed text-sky-100/60">{f.text}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-xs text-sky-200/45">
          Locally hosted pilot · Private files · Invite-only accounts
        </div>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex size-10 items-center justify-center rounded-xl bg-[#0b1f3a] text-teal-300">
              <Anchor className="size-5" />
            </div>
            <div>
              <div className="text-base font-semibold">VesselPortal</div>
              <div className="text-xs text-muted-foreground">Executive Vessel Management</div>
            </div>
          </div>

          <LoginForm
            demoAccounts={showDemo ? DEMO_ACCOUNTS : null}
            demoPassword={showDemo ? DEMO_PASSWORD : null}
          />

          <p className="mt-8 text-center text-xs text-muted-foreground">
            Accounts are created by your System Admin. Public sign-up is disabled.
          </p>
        </div>
      </div>
    </div>
  );
}
