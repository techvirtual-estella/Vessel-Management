"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { CircleAlert, Eye, EyeOff, Loader2, Lock, LogIn, Mail } from "lucide-react";
import { loginAction, type LoginState } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type DemoAccount = { role: string; email: string };

export function LoginForm({
  demoAccounts,
  demoPassword,
}: {
  demoAccounts: DemoAccount[] | null;
  demoPassword: string | null;
}) {
  const [state, formAction, pending] = useActionState<LoginState | undefined, FormData>(loginAction, undefined);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const demo = demoAccounts && demoPassword ? { accounts: demoAccounts, password: demoPassword } : null;

  return (
    <div>
      <div className="mb-7">
        <h2 className="text-2xl font-semibold tracking-tight">Sign in to the portal</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Use the account provided by your System Admin.
        </p>
      </div>

      <form action={formAction} className="space-y-4">
        {state?.error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{state.error}</span>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="email">Email address</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              placeholder="name@company.com"
              className="h-10 pl-9"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              className="h-10 pr-10 pl-9"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          <Link
            href="/forgot-password"
            className="text-[.8125rem] font-medium text-teal-700 underline-offset-2 hover:underline"
          >
            Forgot email or password?
          </Link>
        </div>

        <Button type="submit" size="lg" className="mt-2 h-10 w-full" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      {demo ? (
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4">
          <div className="mb-1 text-xs font-semibold tracking-wide text-slate-700 uppercase">
            Pilot demo accounts
          </div>
          <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
            Click a role to fill its credentials. Shared password:{" "}
            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[.75rem] text-slate-700 ring-1 ring-slate-200">
              {demo.password}
            </code>
            . Remove these hints before real use.
          </p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {demo.accounts.map((acct) => (
              <button
                key={acct.email}
                type="button"
                onClick={() => {
                  setEmail(acct.email);
                  setPassword(demo.password);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-teal-400 hover:bg-teal-50/50"
              >
                {acct.role}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
