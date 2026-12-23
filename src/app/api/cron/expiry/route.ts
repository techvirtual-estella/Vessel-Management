import { NextResponse } from "next/server";
import { runExpiryDigest } from "@/lib/digest";

/**
 * Triggers the daily certificate expiry digest.
 * Call with `Authorization: Bearer <CRON_SECRET>`, e.g. from Windows Task Scheduler
 * or the optional cron sidecar. The in-process scheduler also fires this at 08:00.
 */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || header !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runExpiryDigest("cron");
    return NextResponse.json({
      ok: true,
      matchedCount: result.matchedCount,
      ranAt: result.ranAt,
      alreadyRan: result.alreadyRan,
      logFile: "logs/expiry-digest.log",
    });
  } catch (error) {
    console.error("[cron] expiry digest failed", error);
    return NextResponse.json({ error: "Digest failed" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ error: "Use POST with the cron secret." }, { status: 405 });
}
