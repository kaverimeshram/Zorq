import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";
import { middleware } from "@/middleware";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { marketCacheHeaders } from "@/lib/http/cache";
import { POST as upsertMember } from "@/app/api/committee/members/route";

function apiRequest(path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`http://localhost${path}`, init);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("API middleware", () => {
  it("rejects oversized and length-less request bodies before any route runs", async () => {
    const big = await middleware(
      apiRequest("/api/proposals", {
        method: "POST",
        headers: { "content-length": String(64 * 1024 + 1), "x-real-ip": "10.0.0.1" },
      })
    );
    expect(big.status).toBe(413);

    const chunked = await middleware(
      apiRequest("/api/proposals", {
        method: "POST",
        headers: { "transfer-encoding": "chunked", "x-real-ip": "10.0.0.2" },
      })
    );
    expect(chunked.status).toBe(411);
  });

  it("rate-limits agent routes per client and leaves other clients alone", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const scan = (ip: string) =>
      middleware(
        apiRequest("/api/opportunities/scan", {
          method: "POST",
          headers: { "content-length": "2", "x-real-ip": ip },
        })
      );
    for (let i = 0; i < 10; i += 1) expect((await scan("10.0.0.3")).status).toBe(200);
    const limited = await scan("10.0.0.3");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await scan("10.0.0.4")).status).toBe(200);
  });

  it("enforces the shared Supabase counter across instances and fails open if it is down", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    const scan = () =>
      middleware(
        apiRequest("/api/opportunities/scan", {
          method: "POST",
          headers: { "content-length": "2", "x-real-ip": "10.0.0.9" },
        })
      );
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("false", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await scan()).status).toBe(429);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/rest/v1/rpc/klyro_rate_limit_hit");

    fetchMock.mockRejectedValueOnce(new Error("down"));
    expect((await scan()).status).toBe(200);
    vi.unstubAllGlobals();
  });
});

describe("production persistence and bootstrap guards", () => {
  it("refuses signed writes in production when Supabase is not configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const result = await authorizeMemberHeaders({
      headers: new Headers(),
      committeeId: "c",
      action: "VOTE",
      targetId: "t",
      members: [],
      allowedRoles: ["chair"],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(503);
  });

  it("allows an explicit in-memory demo opt-in", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_IN_MEMORY_STORE", "true");
    const result = await authorizeMemberHeaders({
      headers: new Headers(),
      committeeId: "c",
      action: "VOTE",
      targetId: "t",
      members: [],
      allowedRoles: ["chair"],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("blocks first-Chair registration in production without BOOTSTRAP_CHAIR_WALLET", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_IN_MEMORY_STORE", "true");
    vi.stubEnv("BOOTSTRAP_CHAIR_WALLET", "");
    const body = JSON.stringify({
      walletAddress: Keypair.generate().publicKey.toBase58(),
      displayName: "First come",
      role: "chair",
      isActive: true,
    });
    const res = await upsertMember(
      new Request("http://localhost/api/committee/members", { method: "POST", body })
    );
    expect(res.status).toBe(403);
  });
});

describe("market cache headers", () => {
  it("caches healthy upstream responses at the CDN and never caches failures", () => {
    expect(marketCacheHeaders(true)["Cache-Control"]).toContain("s-maxage=60");
    expect(marketCacheHeaders(false)["Cache-Control"]).toBe("no-store");
  });
});
