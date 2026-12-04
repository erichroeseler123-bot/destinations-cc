import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, isValidAdminSession } from "@/lib/adminAccess";
import { verifyCollectorServerAuth } from "@/lib/dcc/analytics/collector";
import { runAnalyticsWorker } from "@/lib/dcc/analytics/worker";
import { pollViatorModifiedSinceWithCheckpoint } from "@/lib/dcc/commerce";
import { getViatorCapabilities } from "@/lib/viator/access";
import { getViatorServerConfig } from "@/lib/viator/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function pollViatorOutcomes() {
  const config = getViatorServerConfig();
  const capabilities = getViatorCapabilities();

  if (!config.apiKey) {
    return { status: "not_configured" as const, provider: "viator" };
  }
  if (!capabilities.canUseBookingReporting) {
    return {
      status: "not_enabled" as const,
      provider: "viator",
      accessTier: capabilities.accessTier,
    };
  }

  try {
    const run = await pollViatorModifiedSinceWithCheckpoint({
      pollerId: "viator_modified_since_primary",
    });
    return {
      status: "ok" as const,
      provider: "viator",
      recordedAt: run.recordedAt,
      fetchedCount: run.fetchedCount,
      ingestedCount: run.ingestedCount,
      deduplicatedCount: run.deduplicatedCount,
      matchedCount: run.matchedCount,
      unmatchedCount: run.unmatchedCount,
      skippedDueToActiveLease: run.skippedDueToActiveLease,
    };
  } catch {
    // Keep booking-feed errors isolated from the pageview analytics worker.
    return { status: "error" as const, provider: "viator", error: "poll_failed" };
  }
}

function isAuthorizedWorkerTrigger(request: NextRequest): boolean {
  if (verifyCollectorServerAuth(request.headers)) return true;

  const cronSecret = process.env.CRON_SECRET?.trim() || process.env.INTERNAL_CRON_KEY?.trim();
  const auth = request.headers.get("authorization")?.trim() || "";
  if (cronSecret && auth === `Bearer ${cronSecret}`) return true;

  const session = request.cookies.get(ADMIN_SESSION_COOKIE)?.value || null;
  if (isValidAdminSession(session)) return true;

  // Allow Preview local/nonprod trigger when explicitly non-production
  if (process.env.VERCEL_ENV !== "production" && request.headers.get("x-dcc-preview-worker") === "1") {
    return true;
  }

  return false;
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedWorkerTrigger(request)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      batchSize?: number;
      maxBatches?: number;
      singleLeaseMode?: boolean;
    };
    const result = await runAnalyticsWorker({
      batchSize: typeof body.batchSize === "number" ? body.batchSize : undefined,
      maxBatches: typeof body.maxBatches === "number" ? body.maxBatches : undefined,
      singleLeaseMode: Boolean(body.singleLeaseMode),
    });
    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        ...(result.dbTelemetry
          ? {
              "X-DCC-Analytics-Backend": `${result.dbTelemetry.backend}:${result.dbTelemetry.databaseName}`,
            }
          : {}),
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: "worker_failed",
        message: err instanceof Error ? err.message : "unknown_error",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedWorkerTrigger(request)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  // Skip waking Neon Postgres during hard env-var kill switch (`0` DB wakes)
  const hardKill = (process.env.DCC_ANALYTICS_KILL_SWITCH || "").trim().toLowerCase();
  if (hardKill === "1" || hardKill === "true" || hardKill === "on") {
    return NextResponse.json(
      { ok: true, skipped: true, reason: "env_kill_switch_active" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const result = await runAnalyticsWorker();
    const commercialOutcomePoll = await pollViatorOutcomes();
    return NextResponse.json({ ...result, commercialOutcomePoll }, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        ...(result.dbTelemetry
          ? {
              "X-DCC-Analytics-Backend": `${result.dbTelemetry.backend}:${result.dbTelemetry.databaseName}`,
            }
          : {}),
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: "worker_failed",
        message: err instanceof Error ? err.message : "unknown_error",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
