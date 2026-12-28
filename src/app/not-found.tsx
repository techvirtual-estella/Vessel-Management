import Link from "next/link";
import { Compass, LayoutDashboard } from "lucide-react";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f4f6f9] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-[#0c2140] text-teal-300">
          <Compass className="size-6" />
        </div>
        <p className="mt-5 text-[.75rem] font-semibold tracking-[0.12em] text-teal-700 uppercase">Error 404</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">This page is not on the chart</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          The page or record you are looking for does not exist, or it may have been archived or removed.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0c2140] px-4 text-sm font-medium text-white transition-colors hover:bg-[#14315c]"
          >
            <LayoutDashboard className="size-4" /> Back to Dashboard
          </Link>
          <Link
            href="/vessels"
            className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            Vessel register
          </Link>
        </div>
        <p className="mt-6 text-[.75rem] text-slate-400">Vessel Management Portal · shore-side fleet operations</p>
      </div>
    </div>
  );
}
