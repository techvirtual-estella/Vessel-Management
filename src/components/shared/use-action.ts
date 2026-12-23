"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/action-result";

type OkResult<T> = Extract<ActionResult<T>, { ok: true }>;

/**
 * Small client helper for calling server actions from dialogs/buttons:
 * handles the busy flag, success/error toasts and router.refresh().
 */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function run<T>(
    fn: () => Promise<ActionResult<T>>,
    opts?: {
      onSuccess?: (result: OkResult<T>) => void;
      silent?: boolean;
      successMessage?: string;
    },
  ): Promise<ActionResult<T> | undefined> {
    if (busy) return undefined;
    setBusy(true);
    try {
      const result = await fn();
      if (result.ok) {
        if (!opts?.silent) toast.success(opts?.successMessage ?? result.message ?? "Saved.");
        opts?.onSuccess?.(result as OkResult<T>);
        router.refresh();
      } else {
        toast.error(result.error);
      }
      return result;
    } catch (error) {
      console.error("[action]", error);
      toast.error("Could not complete the request. Please try again.");
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  return { busy, run };
}
