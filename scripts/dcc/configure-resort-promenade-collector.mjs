#!/usr/bin/env node
/**
 * Safe, reviewed readiness & provisioning CLI for connecting Resort Promenade
 * (`resort-promenade`) to Destination Command Center's production `dcc.metrics.v2` collector.
 *
 * Modes:
 *   - Default (`--check` / dry-run): ZERO writes. Audits Vercel env var names & scope isolation
 *     across `destinations-cc` and `resort-promenade` (never printing secret values) and verifies
 *     live CORS preflight on `https://www.destinationcommandcenter.com/api/v2/analytics/collect`.
 *   - `--apply-production`: Pulls DCC's Production collector secrets into an ephemeral local
 *     temp file (deleted in `finally`) and configures `DCC_ANALYTICS_COLLECT_URL`,
 *     `DCC_ANALYTICS_INTERNAL_SECRET`, and `DCC_ANALYTICS_TRIP_KEY_V1` strictly in
 *     `resort-promenade`'s `production` Vercel environment (leaving `preview` & `development`
 *     isolated).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PRODUCTION_COLLECT_URL =
  "https://www.destinationcommandcenter.com/api/v2/analytics/collect";
const REQUIRED_RP_PROD_VARS = [
  "DCC_ANALYTICS_COLLECT_URL",
  "DCC_ANALYTICS_INTERNAL_SECRET",
  "DCC_ANALYTICS_TRIP_KEY_V1",
];

const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const applyProduction = args.has("--apply-production");
const findArgPrefix = (prefix) => {
  const hit = rawArgs.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
};
const dccProjectDir =
  findArgPrefix("--dcc-dir=") ||
  process.env.DCC_VERCEL_PROJECT_DIR ||
  path.resolve(process.cwd());
const rpProjectDir =
  findArgPrefix("--rp-dir=") ||
  process.env.RP_VERCEL_PROJECT_DIR ||
  path.resolve(process.cwd(), "..", "resort-promenade");

function runVercel(cwd, vercelArgs, stdinText = undefined) {
  if (process.platform === "win32") {
    const quoted = vercelArgs
      .map((a) => (/^[A-Za-z0-9_./:-]+$/.test(a) ? a : `"${a}"`))
      .join(" ");
    return execFileSync("cmd.exe", ["/d", "/s", "/c", `"vercel.cmd ${quoted}"`], {
      cwd,
      encoding: "utf8",
      input: stdinText,
      windowsHide: true,
      windowsVerbatimArguments: true,
      stdio: [stdinText !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
    });
  }
  return execFileSync("vercel", vercelArgs, {
    cwd,
    encoding: "utf8",
    input: stdinText,
    stdio: [stdinText !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
  });
}

function parseEnvListOutput(rawText) {
  const entries = [];
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("name ") || trimmed.startsWith(">") || trimmed.startsWith("-")) {
      continue;
    }
    const m = /^([A-Z0-9_]+)\s+\S+\s+(?:Sensitive|Non-sensitive|Encrypted|Plain)\s+(.+?)\s+\d+[smhdwy]\s+ago$/i.exec(
      trimmed,
    );
    if (m) {
      const envs = m[2]
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      entries.push({ name: m[1], environments: envs });
    }
  }
  return entries;
}

function parseDotEnvFile(filePath) {
  const map = new Map();
  const content = fs.readFileSync(filePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eqIdx = t.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = t.slice(0, eqIdx).trim();
    let val = t.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    map.set(key, val);
  }
  return map;
}

async function main() {
  console.log(
    `[dcc-rp-collector] Mode: ${applyProduction ? "APPLY-PRODUCTION" : "CHECK (read-only dry run)"}`,
  );

  const dccEnvEntries = parseEnvListOutput(runVercel(dccProjectDir, ["env", "ls"]));
  const rpEnvEntries = parseEnvListOutput(runVercel(rpProjectDir, ["env", "ls"]));

  const hasEnvInScope = (entries, name, scope) =>
    entries.some(
      (e) =>
        e.name === name &&
        e.environments.some((env) => env === scope || env.startsWith(`${scope} `)),
    );

  const dccHasInternalSecret = hasEnvInScope(
    dccEnvEntries,
    "DCC_ANALYTICS_INTERNAL_SECRET",
    "production",
  );
  const dccHasTripKey = hasEnvInScope(
    dccEnvEntries,
    "DCC_ANALYTICS_TRIP_KEY_V1",
    "production",
  );

  const rpProdStatus = Object.fromEntries(
    REQUIRED_RP_PROD_VARS.map((k) => [k, hasEnvInScope(rpEnvEntries, k, "production")]),
  );
  const rpPreviewCollectLeak =
    hasEnvInScope(rpEnvEntries, "DCC_ANALYTICS_COLLECT_URL", "preview") ||
    hasEnvInScope(rpEnvEntries, "DCC_BASE_URL", "preview");

  // Check live CORS preflight for Origin: https://resortpromenade.com
  const corsRes = await fetch(PRODUCTION_COLLECT_URL, {
    method: "OPTIONS",
    headers: {
      Origin: "https://resortpromenade.com",
      "Access-Control-Request-Method": "POST",
    },
  });
  const allowOriginHeader = corsRes.headers.get("access-control-allow-origin");

  const report = {
    mode: applyProduction ? "apply_production" : "check_only",
    dccProductionSecretsPresent: {
      DCC_ANALYTICS_INTERNAL_SECRET: dccHasInternalSecret,
      DCC_ANALYTICS_TRIP_KEY_V1: dccHasTripKey,
    },
    resortPromenadeProductionVarsPresent: rpProdStatus,
    resortPromenadePreviewIsolated: !rpPreviewCollectLeak,
    liveCollectorPreflight: {
      status: corsRes.status,
      allowOriginHeader,
      echoesResortPromenadeOrigin: allowOriginHeader === "https://resortpromenade.com",
    },
  };

  console.log(JSON.stringify(report, null, 2));

  if (!applyProduction) {
    return;
  }

  if (!dccHasInternalSecret || !dccHasTripKey) {
    throw new Error(
      "Missing DCC_ANALYTICS_INTERNAL_SECRET or DCC_ANALYTICS_TRIP_KEY_V1 on destinations-cc Production.",
    );
  }

  const tmpFile = path.join(
    os.tmpdir(),
    `dcc-prod-collector-sync-${process.pid}-${Date.now()}.env`,
  );
  try {
    runVercel(dccProjectDir, [
      "env",
      "pull",
      tmpFile,
      "--environment=production",
      "--yes",
    ]);
    const pulled = parseDotEnvFile(tmpFile);
    const internalSecret = pulled.get("DCC_ANALYTICS_INTERNAL_SECRET");
    const tripKeyV1 = pulled.get("DCC_ANALYTICS_TRIP_KEY_V1");
    if (!internalSecret || !tripKeyV1) {
      throw new Error("Failed to read required collector secrets from temporary pull.");
    }

    const toSet = [
      ["DCC_ANALYTICS_COLLECT_URL", PRODUCTION_COLLECT_URL],
      ["DCC_ANALYTICS_INTERNAL_SECRET", internalSecret],
      ["DCC_ANALYTICS_TRIP_KEY_V1", tripKeyV1],
    ];

    for (const [key, val] of toSet) {
      if (rpProdStatus[key]) {
        console.log(`[dcc-rp-collector] Skipping ${key} (already present on resort-promenade Production)`);
        continue;
      }
      runVercel(
        rpProjectDir,
        ["env", "add", key, "production", "--sensitive"],
        val,
      );
      console.log(`[dcc-rp-collector] Added ${key} to resort-promenade (Production only)`);
    }
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
}

main().catch((err) => {
  console.error("[dcc-rp-collector] Failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
