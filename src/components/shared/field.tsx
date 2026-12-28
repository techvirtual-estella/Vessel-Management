import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Compact labelled form field used across dialogs. */
export function Field({
  label,
  htmlFor,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-[.8438rem] font-medium text-slate-700">
        {label}
        {required ? <span className="ml-0.5 text-red-500">*</span> : null}
      </label>
      {children}
      {hint ? <p className="text-[.7813rem] leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
