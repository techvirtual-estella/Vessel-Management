"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[portal] page error", error);
  }, [error]);

  return (
    <div className="mx-auto max-w-xl rounded-xl border border-red-200 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-8">
      <div className="flex size-11 items-center justify-center rounded-xl bg-red-50 text-red-600">
        <AlertTriangle className="size-5" />
      </div>
      <h1 className="mt-4 text-lg font-semibold tracking-tight text-slate-900">This page could not be loaded</h1>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
        Something went wrong while preparing this view — for example the database may be briefly unavailable. Your data
        has not been changed by this error. Try again; if the problem persists, check the portal container logs.
      </p>
      {error.digest ? (
        <p className="mt-3 font-mono text-[.75rem] text-slate-400">Reference: {error.digest}</p>
      ) : null}
      <div className="mt-5">
        <Button type="button" onClick={() => reset()}>
          <RotateCcw className="size-4" /> Try again
        </Button>
      </div>
    </div>
  );
}
