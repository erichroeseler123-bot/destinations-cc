import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { requireWnoInternalAuditAuth } from "../../apps/welcometoneworleanstours/app/api/internal/_auth";
import { GET as getProdAudit } from "../../apps/welcometoneworleanstours/app/api/internal/wno-production-audit/route";
import { GET as getSeoAudit } from "../../apps/welcometoneworleanstours/app/api/internal/wno-seo-audit/route";
import { GET as getLinkAudit } from "../../apps/welcometoneworleanstours/app/api/internal/wno-link-audit/route";
import { GET as getImageAudit } from "../../apps/welcometoneworleanstours/app/api/internal/wno-image-audit/route";
import { GET as getCompletionAudit } from "../../apps/welcometoneworleanstours/app/api/internal/wno-completion-audit/route";
import { proxy as wnoProxy } from "../../apps/welcometoneworleanstours/proxy";
import { proxy as rootProxy } from "../../proxy";
import nextConfig from "../../apps/welcometoneworleanstours/next.config.mjs";
import { buildWtonotSitemapPaths } from "../../app/sitemap.xml/handler";

function mockWnoReq(pathname: string, headers: Record<string, string> = {}) {
  return new NextRequest(`https://www.welcometoneworleanstours.com${pathname}`, {
    headers: {
      host: "www.welcometoneworleanstours.com",
      "x-forwarded-host": "www.welcometoneworleanstours.com",
      ...headers,
    },
  });
}

test("WNO internal audit auth gate, 308 consolidation, and orphan link resolution", async (t) => {
  await t.test("1. requireWnoInternalAuditAuth fails closed with 401 when no secret configured", () => {
    const res = requireWnoInternalAuditAuth(
      mockWnoReq("/api/internal/wno-seo-audit", {
        authorization: "Bearer anything",
      }),
      {} as NodeJS.ProcessEnv,
    );
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.response.status, 401);
    }
  });

  await t.test("2. All four WTNO secret env fallbacks authenticate and reject bad tokens", () => {
    for (const key of [
      "DCC_INTERNAL_API_SECRET",
      "INTERNAL_API_SECRET",
      "CRON_SECRET",
      "ADMIN_ACCESS_KEY",
    ] as const) {
      const env = { [key]: "super-secret-value-123" } as unknown as NodeJS.ProcessEnv;

      const bad = requireWnoInternalAuditAuth(
        mockWnoReq("/api/internal/wno-link-audit", {
          authorization: "Bearer wrong-token",
        }),
        env,
      );
      assert.equal(bad.ok, false);

      const good = requireWnoInternalAuditAuth(
        mockWnoReq("/api/internal/wno-link-audit", {
          authorization: "Bearer super-secret-value-123",
        }),
        env,
      );
      assert.equal(good.ok, true);
      if (good.ok) {
        assert.equal(good.forwardAuthHeader, "Bearer super-secret-value-123");
      }
    }
  });

  await t.test("3. All five /api/internal/wno-*-audit handlers return 401 without valid auth", async () => {
    const saved = {
      DCC_INTERNAL_API_SECRET: process.env.DCC_INTERNAL_API_SECRET,
      INTERNAL_API_SECRET: process.env.INTERNAL_API_SECRET,
      CRON_SECRET: process.env.CRON_SECRET,
      ADMIN_ACCESS_KEY: process.env.ADMIN_ACCESS_KEY,
    };
    process.env.DCC_INTERNAL_API_SECRET = "expected-test-secret";
    try {
      const handlers = [
        getProdAudit,
        getSeoAudit,
        getLinkAudit,
        getImageAudit,
        getCompletionAudit,
      ];
      for (const handler of handlers) {
        const res = await handler(mockWnoReq("/api/internal/test"));
        assert.equal(res.status, 401);
        const body = await res.json();
        assert.equal(body.ok, false);
        assert.equal(body.error, "unauthorized");
      }
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  await t.test("4. /tours-for/first-time-visitors 308-redirects to /guides/first-time-new-orleans-tours and is removed from sitemap", async () => {
    const paths = buildWtonotSitemapPaths();
    assert.equal(paths.includes("/tours-for/first-time-visitors"), false);
    assert.equal(paths.includes("/guides/first-time-new-orleans-tours"), true);

    const wnoRes = await wnoProxy(mockWnoReq("/tours-for/first-time-visitors?utm_source=test"));
    assert.equal(wnoRes.status, 308);
    assert.equal(
      wnoRes.headers.get("location"),
      "https://www.welcometoneworleanstours.com/guides/first-time-new-orleans-tours?utm_source=test",
    );

    const rootRes = await rootProxy(mockWnoReq("/tours-for/first-time-visitors"), {} as any);
    assert.equal(rootRes.status, 308);
    assert.equal(
      rootRes.headers.get("location"),
      "https://www.welcometoneworleanstours.com/guides/first-time-new-orleans-tours",
    );

    const redirects = await nextConfig.redirects();
    const cfgRedirect = redirects.find(
      (r: { source: string }) => r.source === "/tours-for/first-time-visitors",
    );
    assert.ok(cfgRedirect);
    assert.equal(cfgRedirect.destination, "/guides/first-time-new-orleans-tours");
    assert.equal(cfgRedirect.permanent, true);
  });

  await t.test("5. Public shell, guides index, and category hubs link all 11 remaining previously orphaned pages", () => {
    const shellSrc = fs.readFileSync(
      path.join(process.cwd(), "apps/welcometoneworleanstours/app/components/WnoPublicShell.tsx"),
      "utf8",
    );
    const guidesSrc = fs.readFileSync(
      path.join(process.cwd(), "app/new-orleans/guides/page.tsx"),
      "utf8",
    );
    const categorySrc = fs.readFileSync(
      path.join(process.cwd(), "app/new-orleans/marketplace-category/[categorySlug]/page.tsx"),
      "utf8",
    );

    for (const policyHref of ["/faq", "/terms", "/cancellation-policy", "/accessibility"]) {
      assert.ok(shellSrc.includes(`href="${policyHref}"`), `WnoPublicShell missing ${policyHref}`);
    }

    for (const orphanHref of [
      "/french-quarter-welcome-stop",
      "/guides/plan-new-orleans-tours",
      "/jazz-music-tours",
      "/guides/new-orleans-without-a-car",
      "/guides/jazz-cruise-dinner-or-sightseeing",
      "/covered-swamp-boat-tours",
      "/guides/how-far-are-swamp-tours-from-new-orleans",
    ]) {
      assert.ok(guidesSrc.includes(`"${orphanHref}"`), `Guides index missing ${orphanHref}`);
      assert.ok(categorySrc.includes(`"${orphanHref}"`), `Category hubs missing ${orphanHref}`);
    }
  });
});
