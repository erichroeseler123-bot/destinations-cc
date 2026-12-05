import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export type WnoInternalAuthResult =
  | { ok: true; forwardAuthHeader: string }
  | { ok: false; response: NextResponse };

function readConfiguredSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  const candidates = [
    env.DCC_INTERNAL_API_SECRET,
    env.INTERNAL_API_SECRET,
    env.CRON_SECRET,
    env.ADMIN_ACCESS_KEY,
  ];
  const out: string[] = [];
  for (const raw of candidates) {
    const trimmed = (raw || "").trim();
    if (trimmed && !out.includes(trimmed)) {
      out.push(trimmed);
    }
  }
  return out;
}

function safeSecretEquals(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.byteLength !== b.byteLength) return false;
  return timingSafeEqual(a, b);
}

function extractIncomingSecret(request: Request): string {
  const authHeader = (request.headers.get("authorization") || "").trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  if (bearerMatch?.[1]) {
    return bearerMatch[1].trim();
  }
  const internalHeader = (request.headers.get("x-internal-secret") || "").trim();
  if (internalHeader) return internalHeader;
  const adminHeader = (request.headers.get("x-admin-access-key") || "").trim();
  if (adminHeader) return adminHeader;
  return "";
}

function unauthorizedResponse(): NextResponse {
  return NextResponse.json(
    { ok: false, error: "unauthorized" },
    {
      status: 401,
      headers: {
        "Cache-Control": "no-store",
        "WWW-Authenticate": 'Bearer realm="wno-internal-audit"',
      },
    },
  );
}

export function requireWnoInternalAuditAuth(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): WnoInternalAuthResult {
  const configuredSecrets = readConfiguredSecrets(env);
  if (configuredSecrets.length === 0) {
    // Fail closed when no valid secret is configured in the environment.
    return { ok: false, response: unauthorizedResponse() };
  }

  const provided = extractIncomingSecret(request);
  if (!provided) {
    return { ok: false, response: unauthorizedResponse() };
  }

  const matched = configuredSecrets.find((secret) =>
    safeSecretEquals(provided, secret),
  );
  if (!matched) {
    return { ok: false, response: unauthorizedResponse() };
  }

  return {
    ok: true,
    forwardAuthHeader: `Bearer ${matched}`,
  };
}
