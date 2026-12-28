import Link from "next/link";
import { redirect } from "next/navigation";
import { Anchor, ArrowLeft, KeyRound, MailQuestion } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { ForgotPasswordForm } from "@/components/password-reset-forms";

export const metadata = { title: "Account recovery" };
export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-5 py-10">
      <div className="w-full max-w-xl">
        <div className="mb-7 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-[#0b1f3a] text-teal-300">
            <Anchor className="size-5" />
          </div>
          <div>
            <div className="text-base font-semibold">VesselPortal</div>
            <div className="text-xs text-muted-foreground">Account recovery</div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-8">
          <section>
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                <KeyRound className="size-4" />
              </span>
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-slate-900">Forgot your password?</h1>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  Enter your sign-in email and, when email delivery is configured, we&apos;ll send a single-use reset
                  link that expires in 60 minutes.
                </p>
              </div>
            </div>
            <div className="mt-5">
              <ForgotPasswordForm />
            </div>
          </section>

          <section className="mt-7 border-t border-slate-100 pt-6">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <MailQuestion className="size-4" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-slate-900">Forgot your email address?</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  For security, the portal does not list or confirm account email addresses publicly. Contact your
                  System Admin — they can look up your registered sign-in email under Settings → Users &amp; roles and
                  give it to you directly.
                </p>
              </div>
            </div>
          </section>

          <div className="mt-7 border-t border-slate-100 pt-5">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 underline-offset-2 hover:underline"
            >
              <ArrowLeft className="size-4" />
              Back to sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
