"use client";

import { useEffect } from "react";

/** Scrolls a deep-linked record (from a notification href) into view on mount. */
export function FocusScroll({ targetId }: { targetId: string }) {
  useEffect(() => {
    const el = document.getElementById(targetId);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [targetId]);
  return null;
}
