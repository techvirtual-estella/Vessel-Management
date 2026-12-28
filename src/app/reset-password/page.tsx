import Link from "next/link";
import { Anchor, ArrowLeft, CircleAlert } from "lucide-react";
import { isValidPasswordResetToken } from "@/lib/password-reset";
import { ResetPasswordForm } from "@/components/password-reset-forms";

export const metadata = {
  title: "Reset password",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = one(params.token);
  const valid = token ? await isValidPasswordResetToken(token) : false;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-5 py-10">
      <div className="w-full max-w-md">
        <div className="mb-7 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-[#0b1f3a] text-teal-300">
            <Anchor className="size-5" />
          </div>
          <div>
            <div className="text-base font-semibold">VesselPortal</div>
            <div className="text-xs text-muted-foreground">Password recovery</div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-8">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Choose a new password</h1>
          {valid ? (
            <>
              <p className="mt-1.5 mb-5 text-sm leading-relaxed text-muted-foreground">
                This reset link is single use and expires 60 minutes after it was generated.
              </p>
              <ResetPasswordForm token={token} />
            </>
          ) : (
            <>
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <span>
                  This password reset link is invalid, has already been used, or has expired. Request a new link or ask
                  your System Admin to generate one from Settings.
                </span>
              </div>
              <Link
                href="/forgot-password"
                className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 underline-offset-2 hover:underline"
              >
                <ArrowLeft className="size-4" />
                Request a new reset link
              </Link>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          <Link href="/login" className="underline-offset-2 hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
