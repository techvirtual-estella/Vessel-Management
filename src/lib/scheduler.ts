// In-process scheduler. Started once from instrumentation.ts when the Next.js
// server boots. Fires the daily expiry digest at 08:00 in the portal timezone
// and warms the weather overview cache every 15 minutes.

import cron from "node-cron";

const globalForScheduler = globalThis as unknown as { __vpSchedulerStarted?: boolean };

export function startScheduler(): void {
  if (globalForScheduler.__vpSchedulerStarted) return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.ENABLE_SCHEDULER === "false") return;

  globalForScheduler.__vpSchedulerStarted = true;
  const timezone = process.env.APP_TIMEZONE || "Asia/Manila";

  cron.schedule(
    "0 8 * * *",
    async () => {
      try {
        const { runExpiryDigest } = await import("./digest");
        const result = await runExpiryDigest("cron");
        console.log(
          `[scheduler] expiry digest written (${result.matchedCount} certificate(s) need attention) -> ${result.logFile}`,
        );
      } catch (error) {
        console.error("[scheduler] expiry digest failed", error);
      }
    },
    { timezone, name: "daily-expiry-digest", noOverlap: true },
  );

  console.log(`[scheduler] daily expiry digest scheduled for 08:00 (${timezone})`);

  cron.schedule(
    "*/15 * * * *",
    async () => {
      try {
        const { warmMacroWeather } = await import("./weather");
        const snapshot = await warmMacroWeather();
        console.log(
          `[scheduler] weather overview refreshed (${snapshot.points.length} grid points, fetched ${snapshot.fetchedAt})`,
        );
      } catch (error) {
        console.error("[scheduler] weather overview refresh failed", error);
      }
    },
    { timezone, name: "weather-overview-refresh", noOverlap: true },
  );

  console.log(`[scheduler] weather overview refresh scheduled every 15 minutes (${timezone})`);

  // Catch-up certificate renewal tasks on boot (e.g. if the PC was off at 08:00).
  void import("./certificate-tasks")
    .then(({ syncCertificateRenewalTasks }) => syncCertificateRenewalTasks())
    .catch((error) => console.error("[scheduler] certificate renewal task sync failed", error));

  // Warm the weather cache shortly after boot so the first map view is fast.
  // Slight delay avoids competing with startup requests.
  setTimeout(() => {
    void import("./weather")
      .then(({ warmMacroWeather }) => warmMacroWeather())
      .then((snapshot) =>
        console.log(
          `[scheduler] weather overview warm-up complete (${snapshot.points.length} grid points)`,
        ),
      )
      .catch((error) => console.error("[scheduler] weather overview warm-up failed", error));
  }, 8_000).unref();
}
