import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type CalendarEventType = "ncr" | "drill" | "cert" | "wo";

export type CalendarEvent = {
  /** Date-only key YYYY-MM-DD (UTC). */
  date: string;
  type: CalendarEventType;
  title: string;
  meta?: string;
  href?: string;
};

export const CALENDAR_EVENT_META: Record<
  CalendarEventType,
  { label: string; dot: string; chip: string; text: string }
> = {
  ncr: {
    label: "NCR due",
    dot: "bg-rose-500",
    chip: "bg-rose-50 text-rose-700 ring-rose-600/20",
    text: "text-rose-700",
  },
  drill: {
    label: "Safety drill",
    dot: "bg-teal-500",
    chip: "bg-teal-50 text-teal-700 ring-teal-600/20",
    text: "text-teal-700",
  },
  cert: {
    label: "Certificate expiry",
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-800 ring-amber-600/25",
    text: "text-amber-800",
  },
  wo: {
    label: "Maintenance item",
    dot: "bg-blue-500",
    chip: "bg-blue-50 text-blue-700 ring-blue-600/20",
    text: "text-blue-700",
  },
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EVENT_ORDER: CalendarEventType[] = ["ncr", "drill", "cert", "wo"];

function monthTitle(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, (month || 1) - 1, 1)));
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Month-switchable operational calendar. Month navigation is plain links
 * (`?month=YYYY-MM`) so the view is bookmarkable and shareable. Hovering a
 * day reveals a popover listing its pending items (CSS-only, no client state).
 */
export function AuditsCalendar({
  month,
  today,
  prevHref,
  nextHref,
  thisMonthHref,
  events,
}: {
  month: string;
  today: string;
  prevHref: string;
  nextHref: string;
  thisMonthHref: string | null;
  events: CalendarEvent[];
}) {
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay(); // 0 = Sunday
  const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const title = monthTitle(month);

  const byDate = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const list = byDate.get(event.date);
    if (list) list.push(event);
    else byDate.set(event.date, [event]);
  }

  const cells: ({ day: number; date: string; weekday: number } | null)[] = [];
  for (let index = 0; index < totalCells; index++) {
    const day = index - firstWeekday + 1;
    if (day < 1 || day > daysInMonth) {
      cells.push(null);
    } else {
      cells.push({ day, date: isoDate(year, monthNumber, day), weekday: index % 7 });
    }
  }

  const activeTypes = EVENT_ORDER.filter((type) => events.some((event) => event.type === type));

  return (
    <section className="mb-5 rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      {/* Header: month name + prev/next arrows */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
            <CalendarDays className="size-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Operational calendar</h2>
            <p className="text-[.75rem] text-slate-500">
              NCR due dates, safety drills, certificate expiries and maintenance items. Hover a day for details.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Link
            href={prevHref}
            aria-label="Previous month"
            title="Previous month"
            className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <ChevronLeft className="size-4" />
          </Link>
          <span className="min-w-[124px] text-center text-sm font-semibold text-slate-900 tabular-nums">{title}</span>
          <Link
            href={nextHref}
            aria-label="Next month"
            title="Next month"
            className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <ChevronRight className="size-4" />
          </Link>
          {thisMonthHref ? (
            <Link
              href={thisMonthHref}
              className="ml-1 inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              Today
            </Link>
          ) : null}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-5 py-2 text-[.75rem] text-slate-500">
        {EVENT_ORDER.map((type) => {
          const meta = CALENDAR_EVENT_META[type];
          const count = events.filter((event) => event.type === type).length;
          return (
            <span key={type} className={cn("inline-flex items-center gap-1.5", count === 0 && "opacity-45")}>
              <span className={cn("size-2 rounded-full", meta.dot)} />
              {meta.label}
              {count > 0 ? <span className="font-semibold text-slate-700 tabular-nums">({count})</span> : null}
            </span>
          );
        })}
        <span className="ml-auto text-[.7188rem] text-slate-400">
          Showing {events.length} item{events.length === 1 ? "" : "s"} in {title}
          {activeTypes.length === 0 ? " · view another month with the arrows" : ""}
        </span>
      </div>

      {/* Weekday header */}
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/70">
        {WEEKDAYS.map((weekday) => (
          <div
            key={weekday}
            className="px-2 py-1.5 text-center text-[.7188rem] font-semibold tracking-[0.06em] text-slate-500 uppercase"
          >
            {weekday}
          </div>
        ))}
      </div>

      {/* 7-column month grid */}
      <div className="grid grid-cols-7">
        {cells.map((cell, index) => {
          if (!cell) {
            return (
              <div
                key={`blank-${index}`}
                className="h-[48px] border-r border-b border-slate-100 bg-slate-50/40 last:border-r-0"
              />
            );
          }
          const dayEvents = byDate.get(cell.date) ?? [];
          const isToday = cell.date === today;
          const weekday = cell.weekday;
          const typeCounts = EVENT_ORDER.map((type) => ({
            type,
            count: dayEvents.filter((event) => event.type === type).length,
          })).filter((item) => item.count > 0);
          return (
            <div
              key={cell.date}
              title={
                dayEvents.length > 0
                  ? dayEvents.map((event) => `${CALENDAR_EVENT_META[event.type].label}: ${event.title}`).join("\n")
                  : undefined
              }
              className={cn(
                "group relative h-[48px] border-r border-b border-slate-100 p-1.5 transition-colors last:border-r-0 hover:z-30 focus-within:z-30",
                dayEvents.length > 0 && "hover:bg-slate-50",
                isToday && "bg-teal-50/50",
              )}
            >
              <div className="flex items-start justify-between gap-1">
                <span
                  className={cn(
                    "inline-flex size-[19px] items-center justify-center rounded-full text-[.75rem] leading-none font-medium tabular-nums",
                    isToday
                      ? "bg-teal-600 text-white"
                      : dayEvents.length > 0
                        ? "font-semibold text-slate-800"
                        : "text-slate-500",
                  )}
                >
                  {cell.day}
                </span>
                {dayEvents.length > 2 ? (
                  <span className="text-[.6563rem] font-medium text-slate-400 tabular-nums">+{dayEvents.length - 2}</span>
                ) : null}
              </div>

              {typeCounts.length > 0 ? (
                <div className="mt-1 flex flex-wrap items-center gap-0.5">
                  {typeCounts.map(({ type, count }) => {
                    const meta = CALENDAR_EVENT_META[type];
                    return (
                      <span
                        key={type}
                        className={cn(
                          "inline-flex h-4 items-center gap-0.5 rounded px-1 text-[.6563rem] leading-none font-semibold ring-1 ring-inset",
                          meta.chip,
                        )}
                        aria-label={`${count} ${meta.label}`}
                      >
                        <span className={cn("size-1.5 rounded-full", meta.dot)} />
                        {count > 1 ? count : ""}
                      </span>
                    );
                  })}
                </div>
              ) : null}

              {/* Hover / focus popover with that day's items */}
              {dayEvents.length > 0 ? (
                <div
                  className={cn(
                    "pointer-events-none invisible absolute top-full z-40 w-64 pt-1 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100",
                    weekday <= 1 ? "left-0" : weekday >= 5 ? "right-0" : "left-1/2 -translate-x-1/2",
                  )}
                >
                  <div className="vp-scrollbar-thin max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2.5 shadow-xl">
                    <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <span className="text-[.75rem] font-semibold text-slate-800 tabular-nums">
                        {new Intl.DateTimeFormat("en-GB", {
                          weekday: "short",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          timeZone: "UTC",
                        }).format(new Date(`${cell.date}T00:00:00.000Z`))}
                      </span>
                      <span className="text-[.7188rem] text-slate-400">
                        {dayEvents.length} item{dayEvents.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    <ul className="space-y-1.5">
                      {dayEvents.map((event, eventIndex) => {
                        const meta = CALENDAR_EVENT_META[event.type];
                        const body = (
                          <>
                            <div className="flex items-center gap-1.5">
                              <span className={cn("size-1.5 shrink-0 rounded-full", meta.dot)} />
                              <span className={cn("text-[.6875rem] font-semibold tracking-wide uppercase", meta.text)}>
                                {meta.label}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[.7813rem] leading-snug font-medium text-slate-800">
                              {event.title}
                            </div>
                            {event.meta ? (
                              <div className="mt-0.5 text-[.7188rem] leading-snug text-slate-500">{event.meta}</div>
                            ) : null}
                          </>
                        );
                        return (
                          <li key={`${event.type}-${eventIndex}`}>
                            {event.href ? (
                              <Link
                                href={event.href}
                                className="block rounded-md px-1.5 py-1 transition-colors hover:bg-slate-50"
                              >
                                {body}
                              </Link>
                            ) : (
                              <div className="px-1.5 py-1">{body}</div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
