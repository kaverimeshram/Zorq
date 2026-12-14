import { describe, expect, it, vi } from "vitest";
import {
  CoinGeckoClient,
  evaluateFreshness,
} from "@/lib/market/coingecko";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("CoinGecko client & staleness checks", () => {
  it("fetches and validates market listings cleanly and uses Demo/Pro headers properly", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse([
        {
          id: "solana",
          symbol: "sol",
          name: "Solana",
          current_price: 185.4,
          market_cap: 88_000_000_000,
          market_cap_rank: 5,
          total_volume: 4_200_000_000,
          price_change_percentage_24h: 4.5,
          last_updated: "2026-12-14T12:00:00Z",
        },
      ])
    );

    const client = new CoinGeckoClient({
      baseUrl: "https://api.coingecko.com/api/v3",
      apiKey: "cg-test-secret",
      isPro: false,
      fetchImpl: fetchMock,
      sleep: async () => undefined,
      now: () => Date.parse("2026-12-14T12:00:00Z"),
    });

    const result = await client.getMarkets({ ids: ["solana"] });
    expect(result.status).toBe("available");
    expect(result.endpointRef).toBe("/api/v3/coins/markets");
    expect(result.observedAt).toBe("2026-12-14T12:00:00.000Z");
    expect(result.data?.[0]?.current_price).toBe(185.4);

    const [, init] = fetchMock.mock.calls[0]!;
    const headers = init?.headers as Record<string, string>;
    expect(headers["x-cg-demo-api-key"]).toBe("cg-test-secret");

    // Second call hits server cache without extra network call
    const cached = await client.getMarkets({ ids: ["solana"] });
    expect(cached.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("handles HTTP 429 rate limits without fabricating fallback numbers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: "rate limit" }, 429));

    const client = new CoinGeckoClient({
      fetchImpl: fetchMock,
      maxRetries: 1,
      retryDelayMs: 0,
      sleep: async () => undefined,
    });

    const result = await client.getSimplePrice(["solana"]);
    expect(result.status).toBe("unavailable");
    expect(result.data).toBeNull();
    expect(result.error?.code).toBe("RATE_LIMITED");
    expect(result.error?.httpStatus).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid CoinGecko API response schemas safely", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        unexpected_field: "corrupt",
      })
    );

    const client = new CoinGeckoClient({
      fetchImpl: fetchMock,
      maxRetries: 0,
    });

    const result = await client.getTrending();
    expect(result.status).toBe("unavailable");
    expect(result.data).toBeNull();
    expect(result.error?.code).toBe("SCHEMA_VALIDATION_FAILED");
  });

  it("handles malformed JSON and network timeouts gracefully", async () => {
    const invalidJsonClient = new CoinGeckoClient({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("{bad json", { status: 200 })),
      maxRetries: 0,
    });
    const invalidRes = await invalidJsonClient.getCoinDetail("solana");
    expect(invalidRes.status).toBe("unavailable");
    expect(invalidRes.error?.code).toBe("INVALID_JSON");

    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    const timeoutClient = new CoinGeckoClient({
      fetchImpl: vi.fn<typeof fetch>().mockRejectedValueOnce(abortErr),
      maxRetries: 0,
    });
    const timeoutRes = await timeoutClient.getMarketChart("solana", 30);
    expect(timeoutRes.status).toBe("unavailable");
    expect(timeoutRes.error?.code).toBe("TIMEOUT");
  });

  it("rejects path-traversal CoinGecko IDs and accepts nullable trending/simple fields", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        solana: {
          usd: null,
          last_updated_at: null,
        },
      })
    );

    const client = new CoinGeckoClient({
      fetchImpl: fetchMock,
      maxRetries: 0,
    });

    const badId = await client.getCoinDetail("../secret");
    expect(badId.status).toBe("unavailable");
    expect(badId.error?.code).toBe("SCHEMA_VALIDATION_FAILED");
    expect(fetchMock).not.toHaveBeenCalled();

    const nullableSpot = await client.getSimplePrice(["solana"]);
    expect(nullableSpot.status).toBe("available");
    expect(nullableSpot.data?.solana?.usd).toBeNull();
  });

  it("classifies stale vs available market timestamps accurately", () => {
    const now = Date.parse("2026-12-14T12:05:00Z");
    expect(evaluateFreshness("2026-12-14T12:04:00Z", 120, now)).toBe("available");
    expect(evaluateFreshness("2026-12-14T12:02:30Z", 120, now)).toBe("stale");
    expect(evaluateFreshness("invalid-date", 120, now)).toBe("unavailable");
  });
});
