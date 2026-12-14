import { NextResponse } from "next/server";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getDailySpentUsd } from "@/lib/db/governance-repo";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { createDevnetConnection, fetchTreasurySnapshot } from "@/lib/solana/connection";
import { inspectSquadsMultisig } from "@/lib/solana/squads";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const overview = await getCommitteeOverview();
    const connection = createDevnetConnection();

    const cgPrices: Record<string, number> = {};
    try {
      const ids = Array.from(
        new Set(["solana", ...overview.activePolicy.approvedTokens.map((t) => t.coingeckoId)])
      );
      const spot = await getCoinGeckoClient().getSimplePrice(ids, false);
      if (spot.data) {
        for (const [k, v] of Object.entries(spot.data)) {
          if (typeof v?.usd === "number" && v.usd > 0) cgPrices[k] = v.usd;
        }
      }
    } catch {
      // Leave prices empty; RPC inspection still reports token amounts honestly
    }

    const [snapshot, dailySpentUsd, squadsStatus] = await Promise.all([
      fetchTreasurySnapshot({
        multisigVaultAddress: overview.committee.treasuryAddress,
        restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
        stablecoinMint: overview.committee.baseStablecoinMint,
        knownTokens: overview.activePolicy.approvedTokens,
        connection,
        usdPricesByCoingeckoId: cgPrices,
      }),
      getDailySpentUsd(overview.committee.id),
      inspectSquadsMultisig({
        multisigAddress: overview.committee.multisigAddress,
        connection,
      }),
    ]);

    const totalKnownUsd =
      snapshot.multisigVault.totalUsd !== null ||
      snapshot.restrictedExecutionAccount.totalUsd !== null
        ? (snapshot.multisigVault.totalUsd ?? 0) +
          (snapshot.restrictedExecutionAccount.totalUsd ?? 0)
        : null;

    const assetUsdByMint = new Map<string, { symbol: string; mint: string; usdValue: number }>();
    for (const token of [
      ...snapshot.multisigVault.tokens,
      ...snapshot.restrictedExecutionAccount.tokens,
    ]) {
      const existing = assetUsdByMint.get(token.mint);
      const addedUsd = token.usdValue ?? 0;
      assetUsdByMint.set(token.mint, {
        symbol: token.symbol,
        mint: token.mint,
        usdValue: (existing?.usdValue ?? 0) + addedUsd,
      });
    }

    const exposureByAsset = Array.from(assetUsdByMint.values()).map((asset) => ({
      ...asset,
      exposurePct:
        totalKnownUsd && totalKnownUsd > 0
          ? Number(((asset.usdValue / totalKnownUsd) * 100).toFixed(2))
          : null,
    }));

    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      committeeName: overview.committee.name,
      activePolicyVersion: overview.activePolicy.version,
      activePolicy: overview.activePolicy,
      dailySpentUsd,
      dailyRemainingUsd: Math.max(0, overview.activePolicy.dailySpendingLimitUsd - dailySpentUsd),
      totalKnownUsd,
      exposureByAsset,
      squadsStatus,
      snapshot,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "ERR_TREASURY_FETCH",
          message: error instanceof Error ? error.message : "Failed to load Devnet treasury snapshot",
        },
      },
      { status: 500 }
    );
  }
}
