"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Horizontal scroll container for the full-year day grid. When an offset is
 * given (current year), it scrolls so today's column sits near the left edge.
 */
export function AutoScrollToday({ offset, children }: { offset: number | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (offset === null || !ref.current) return;
    ref.current.scrollLeft = Math.max(0, offset - 120);
  }, [offset]);

  return (
    <div ref={ref} className="overflow-x-auto">
      {children}
    </div>
  );
}
