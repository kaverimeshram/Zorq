import { describe, expect, it, vi } from "vitest";
import { CoinGeckoClient } from "@/lib/market/coingecko";
import { describeSecuritySignals, holderConcentrationVerdict, largeShareOfLiquidity, summarizeOnchainToken } from "@/lib/market/onchain";
import type { OnchainTokenData, OnchainTokenInfo } from "@/lib/schemas/market";

const MINT = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";

const tokenData: OnchainTokenData = {
  data: {
    id: `solana_${MINT}`,
    attributes: {
      address: MINT,
      name: "Wojak",
      symbol: "WOJAK",
      price_usd: "0.002108045566",
      fdv_usd: "2107721.35423239",
      market_cap_usd: "2107721.3542324",
      total_reserve_in_usd: "324836.6973243275",
      volume_usd: { h24: "235212.154504941" },
    },
  },
  included: [
    {
      id: "solana_FDrY5i5kuadZ1ik8gPS26qjj9Rw9mpufXMegGC2HNSP7",
      type: "pool",
      attributes: {
        address: "FDrY5i5kuadZ1ik8gPS26qjj9Rw9mpufXMegGC2HNSP7",
        name: "WOJAK / SOL",
        reserve_in_usd: "378242.8559",
      },
    },
  ],
};

const tokenInfo: OnchainTokenInfo = {
  data: {
    id: `solana_${MINT}`,
    attributes: {
      address: MINT,
      gt_score: 72.74778837438193,
      gt_verified: true,
      holders: {
        count: 19901,
        distribution_percentage: { top_10: "32.9547", "11_20": "7.1417", "21_40": "9.5026", rest: "50.401" },
        last_updated: "2026-09-29T03:08:40Z",
      },
      mint_authority: "no",
      freeze_authority: "yes",
      is_honeypot: "unknown",
      developer_holding_percentage: "10.72",
    },
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("CoinGecko onchain token research", () => {
  it("uses the same concentration and liquidity boundaries for the preview and Risk", () => {
    expect(holderConcentrationVerdict(null)).toBe("unknown");
    expect(holderConcentrationVerdict(39.99)).toBe("pass");
    expect(holderConcentrationVerdict(40)).toBe("caution");
    expect(holderConcentrationVerdict(60)).toBe("block");
    expect(largeShareOfLiquidity(20, 1000)).toBe(false);
    expect(largeShareOfLiquidity(21, 1000)).toBe(true);
  });

  it("summarizes liquidity, holders and security flags from onchain payloads", () => {
    const summary = summarizeOnchainToken(tokenData, tokenInfo);
    expect(summary.liquidityUsd).toBe(324836.7);
    expect(summary.volume24hUsd).toBe(235212.15);
    expect(summary.topPools[0]).toEqual({
      address: "FDrY5i5kuadZ1ik8gPS26qjj9Rw9mpufXMegGC2HNSP7",
      name: "WOJAK / SOL",
      reserveUsd: 378242.86,
    });
    expect(summary.top10HolderPct).toBe(32.95);
    expect(summary.holderCount).toBe(19901);
    expect(summary.mintAuthority).toBe("no");
    expect(summary.freezeAuthority).toBe("yes");
    expect(summary.isHoneypot).toBeNull();
    expect(summary.gtScore).toBe(72.75);
    expect(describeSecuritySignals(summary)).toContain("Freeze authority active: yes");
  });

  it("returns nulls instead of inventing values when data is missing", () => {
    const summary = summarizeOnchainToken(null, null);
    expect(summary.liquidityUsd).toBeNull();
    expect(summary.top10HolderPct).toBeNull();
    expect(summary.mintAuthority).toBeNull();
    expect(summary.topPools).toEqual([]);
  });

  it("calls the Solana onchain endpoints with the API key and rejects invalid addresses", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(tokenData))
      .mockResolvedValueOnce(jsonResponse(tokenInfo));
    const client = new CoinGeckoClient({
      baseUrl: "https://pro-api.coingecko.com/api/v3",
      apiKey: "cg-test-secret",
      isPro: true,
      fetchImpl: fetchMock,
      sleep: async () => undefined,
    });

    const data = await client.getOnchainTokenData(MINT);
    const info = await client.getOnchainTokenInfo(MINT);
    expect(data.status).toBe("available");
    expect(info.status).toBe("available");
    expect(data.endpointRef).toBe(`/api/v3/onchain/networks/solana/tokens/${MINT}`);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${MINT}?include=top_pools`
    );
    expect(String(fetchMock.mock.calls[1]![0])).toContain(`/tokens/${MINT}/info`);
    const headers = fetchMock.mock.calls[0]![1]?.headers as Record<string, string>;
    expect(headers["x-cg-pro-api-key"]).toBe("cg-test-secret");

    const invalid = await client.getOnchainTokenInfo("not-a-mint/../../x");
    expect(invalid.status).toBe("unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
