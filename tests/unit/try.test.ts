import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/tokens/check/route";
import { playgroundTokens } from "@/components/try/RulesPlayground";

const { data, info, policy } = vi.hoisted(() => ({
  data: vi.fn(),
  info: vi.fn(),
  policy: { minLiquidityUsd: 0, maxTradeSizeUsd: 150 },
}));
vi.mock("@/lib/market/coingecko", () => ({
  getCoinGeckoClient: () => ({ getOnchainTokenData: data, getOnchainTokenInfo: info }),
}));
vi.mock("@/lib/db/committee-repo", () => ({
  getCommitteeOverview: async () => ({ activePolicy: policy }),
}));

const token = playgroundTokens([])[0]!;
const check = () => GET(new Request(`http://localhost/api/tokens/check?address=${token.mint}`));

describe("Try Zorq", () => {
  beforeEach(() => {
    policy.minLiquidityUsd = 0;
    data.mockResolvedValue({
      status: "available",
      observedAt: "2026-12-01T12:00:00Z",
      data: { data: { attributes: { total_reserve_in_usd: "1000000" } } },
    });
    info.mockResolvedValue({
      status: "available",
      observedAt: "2026-12-01T11:59:00Z",
      data: { data: { attributes: {
        mint_authority: "no",
        freeze_authority: "no",
        is_honeypot: "no",
        holders: { distribution_percentage: { top_10: "20" } },
      } } },
    });
  });

  it("does not duplicate or mislabel BONK after a policy update", () => {
    const approved = { ...token, symbol: "BONK" };
    expect(playgroundTokens([approved])).toEqual([approved]);
  });

  it("uses the active liquidity floor and reports the oldest market observation", async () => {
    expect(await (await check()).json()).toMatchObject({
      verdict: "pass", source: { fetchedAt: "2026-12-01T11:59:00Z" },
    });
    policy.minLiquidityUsd = 2_000_000;
    expect((await (await check()).json()).verdict).toBe("block");
    expect(data).toHaveBeenCalledWith(token.mint);
  });

  it("does not call missing holder information a pass or invent a result during an outage", async () => {
    info.mockResolvedValue({ status: "unavailable", data: null });
    expect((await (await check()).json()).verdict).toBe("unknown");
    data.mockResolvedValue({ status: "unavailable", data: null });
    expect((await check()).status).toBe(502);
  });
});
