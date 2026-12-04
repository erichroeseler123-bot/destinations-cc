import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, isValidAdminSession } from "@/lib/adminAccess";
import { verifyCollectorServerAuth } from "@/lib/dcc/analytics/collector";
import {
  readViatorOutcomePollerHealthState,
  writeViatorOutcomePollerHealthState,
} from "@/lib/dcc/analytics/store";
import {
  bridgeViatorOutcomesToAnalytics,
  type ViatorOutcomeAnalyticsBridgeResult,
} from "@/lib/dcc/analytics/viatorOutcomeBridge";
import { runAnalyticsWorker } from "@/lib/dcc/analytics/worker";
import { pollViatorModifiedSinceWithCheckpoint } from "@/lib/dcc/commerce";
import { getViatorCapabilities } from "@/lib/viator/access";
import { getViatorServerConfig } from "@/lib/viator/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Viator affiliate booking-event notifications begin past September 2025.
const VIATOR_AFFILIATE_INITIAL_MODIFIED_SINCE = "2025-10-01T00:00:00Z";
const VIATOR_POLLER_ID = "viator_modified_since_primary";

export async function pollAndBridgeViatorOutcomes(options?: {
  customFetchPage?: (args: {
    cursor?: string;
    modifiedSince?: string;
    count?: number;
  }) => Promise<Record<string, unknown>>;
}) {
  const config = getViatorServerConfig();
  const capabilities = getViatorCapabilities();
  const nowIso = new Date().toISOString();

  if (!config.apiKey && !options?.customFetchPage) {
    await writeViatorOutcomePollerHealthState({
      status: "not_configured",
      pollerId: VIATOR_POLLER_ID,
      providerAccount: config.pid,
      accessTier: capabilities.accessTier,
      lastPolledAt: nowIso,
      lastSuccessAt: null,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastIngestedCount: 0,
      lastBridgedAnalyticsCount: 0,
      lastError: "missing_viator_api_key",
    }).catch(() => undefined);

    return {
      status: "not_configured" as const,
      provider: "viator",
      bridgedQueuedCount: 0,
    };
  }

  if (!capabilities.canUseBookingReporting) {
    await writeViatorOutcomePollerHealthState({
      status: "not_enabled",
      pollerId: VIATOR_POLLER_ID,
      providerAccount: config.pid,
      accessTier: capabilities.accessTier,
      lastPolledAt: nowIso,
      lastSuccessAt: null,
      cursorPresent: false,
      lastFetchedCount: 0,
      lastIngestedCount: 0,
      lastBridgedAnalyticsCount: 0,
      lastError: `unsupported_access_tier:${capabilities.accessTier}`,
    }).catch(() => undefined);

    return {
      status: "not_enabled" as const,
      provider: "viator",
      accessTier: capabilities.accessTier,
      bridgedQueuedCount: 0,
    };
  }

  try {
    const run = await pollViatorModifiedSinceWithCheckpoint({
      pollerId: VIATOR_POLLER_ID,
      initialModifiedSince: VIATOR_AFFILIATE_INITIAL_MODIFIED_SINCE,
      maxPages: 10,
      count: 50,
      customFetchPage: options?.customFetchPage,
    });

    const analyticsBridge: ViatorOutcomeAnalyticsBridgeResult =
      await bridgeViatorOutcomesToAnalytics(run.outcomes);
    const totalBridged =
      analyticsBridge.queuedNewEventsCount + analyticsBridge.updatedExistingBookingsCount;

    await writeViatorOutcomePollerHealthState({
      status: "connected",
      pollerId: VIATOR_POLLER_ID,
      providerAccount: run.providerAccount,
      accessTier: run.accessTier,
      lastPolledAt: run.recordedAt,
      lastSuccessAt: run.recordedAt,
      cursorPresent: Boolean(run.nextCursor),
      lastFetchedCount: run.fetchedCount,
      lastIngestedCount: run.ingestedCount,
      lastBridgedAnalyticsCount: totalBridged,
      lastError: null,
    }).catch(() => undefined);

    return {
      status: "ok" as const,
      provider: "viator",
      recordedAt: run.recordedAt,
      fetchedCount: run.fetchedCount,
      ingestedCount: run.ingestedCount,
      deduplicatedCount: run.deduplicatedCount,
      matchedCount: run.matchedCount,
      unmatchedCount: run.unmatchedCount,
      cursorPresent: Boolean(run.nextCursor),
      skippedDueToActiveLease: run.skippedDueToActiveLease,
      bridgedQueuedCount: analyticsBridge.queuedNewEventsCount,
      analyticsBridge,
    };
  } catch (err) {
    const prev = await readViatorOutcomePollerHealthState().catch(() => null);
    const errMsg = err instanceof Error ? err.message.slice(0, 160) : "poll_failed";
    await writeViatorOutcomePollerHealthState({
      status: "error",
      pollerId: VIATOR_POLLER_ID,
      providerAccount: config.pid,
      accessTier: capabilities.accessTier,
      lastPolledAt: nowIso,
      lastSuccessAt: prev?.lastSuccessAt || null,
      cursorPresent: Boolean(prev?.cursorPresent),
      lastFetchedCount: 0,
      lastIngestedCount: 0,
      lastBridgedAnalyticsCount: 0,
      lastError: errMsg,
    }).catch(() => undefined);

    // Keep booking-feed errors isolated from the pageview analytics worker.
    return {
      status: "error" as const,
      provider: "viator",
      error: "poll_failed",
      message: errMsg,
      bridgedQueuedCount: 0,
    };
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
      pollOutcomes?: boolean;
    };
    let result = await runAnalyticsWorker({
      batchSize: typeof body.batchSize === "number" ? body.batchSize : undefined,
      maxBatches: typeof body.maxBatches === "number" ? body.maxBatches : undefined,
      singleLeaseMode: Boolean(body.singleLeaseMode),
    });
    let commercialOutcomePoll: Awaited<ReturnType<typeof pollAndBridgeViatorOutcomes>> | undefined;
    if (body.pollOutcomes) {
      commercialOutcomePoll = await pollAndBridgeViatorOutcomes();
      if (commercialOutcomePoll.bridgedQueuedCount > 0) {
        const followUp = await runAnalyticsWorker();
        result = {
          ...followUp,
          processedCount: result.processedCount + followUp.processedCount,
          batchesRun: result.batchesRun + followUp.batchesRun,
        };
      }
    }
    return NextResponse.json(
      commercialOutcomePoll ? { ...result, commercialOutcomePoll } : result,
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          ...(result.dbTelemetry
            ? {
                "X-DCC-Analytics-Backend": `${result.dbTelemetry.backend}:${result.dbTelemetry.databaseName}`,
              }
            : {}),
        },
      },
    );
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
    // 1. Flush queued pageviews & seller_handoff_initiated events first so outcome reconciliation can match them.
    let result = await runAnalyticsWorker();
    // 2. Poll Viator /bookings/modified-since and bridge verified outcomes into the analytics ingest queue.
    const commercialOutcomePoll = await pollAndBridgeViatorOutcomes();
    // 3. Immediately materialize any newly bridged booking_outcome_confirmed events in the same cron run.
    if (commercialOutcomePoll.bridgedQueuedCount > 0) {
      const followUp = await runAnalyticsWorker();
      result = {
        ...followUp,
        processedCount: result.processedCount + followUp.processedCount,
        batchesRun: result.batchesRun + followUp.batchesRun,
      };
    }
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
