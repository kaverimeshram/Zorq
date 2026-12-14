import { getCoinGeckoClient } from "@/lib/market/coingecko";
import type { ApprovedTokenConfig } from "@/types/domain";

/** USD spot prices for SOL and the policy's approved tokens; empty on upstream failure. */
export async function loadSpotUsdPrices(
  approvedTokens: ApprovedTokenConfig[],
): Promise<Record<string, number>> {
  const prices: Record<string, number> = {};
  try {
    const ids = Array.from(
      new Set(["solana", ...approvedTokens.map((t) => t.coingeckoId)]),
    );
    const spot = await getCoinGeckoClient().getSimplePrice(ids, false);
    for (const [id, quote] of Object.entries(spot.data ?? {})) {
      if (typeof quote?.usd === "number" && quote.usd > 0)
        prices[id] = quote.usd;
    }
  } catch {
    // Non-fatal: Devnet balances stay inspectable without USD valuation.
  }
  return prices;
}
