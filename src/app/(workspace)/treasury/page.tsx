import { TreasuryClient } from "@/components/treasury/TreasuryClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getDailySpentUsd, listPolicies } from "@/lib/db/governance-repo";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { createDevnetConnection, fetchTreasurySnapshot } from "@/lib/solana/connection";
import { inspectSquadsMultisig } from "@/lib/solana/squads";

export const dynamic = "force-dynamic";

export default async function TreasuryPage() {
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
    // Non-fatal; Devnet vault balances remain inspectable even if CoinGecko is unreachable
  }

  const [snapshot, policies, dailySpentUsd, squads] = await Promise.all([
    fetchTreasurySnapshot({
      multisigVaultAddress: overview.committee.treasuryAddress,
      restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
      stablecoinMint: overview.committee.baseStablecoinMint,
      knownTokens: overview.activePolicy.approvedTokens,
      connection,
      usdPricesByCoingeckoId: cgPrices,
    }),
    listPolicies(overview.committee.id),
    getDailySpentUsd(overview.committee.id),
    inspectSquadsMultisig({
      multisigAddress: overview.committee.multisigAddress,
      connection,
    }),
  ]);

  return (
    <TreasuryClient
      committee={overview.committee}
      members={overview.members}
      initialPolicy={overview.activePolicy}
      initialPolicies={policies}
      initialSnapshot={snapshot}
      initialDailySpentUsd={dailySpentUsd}
      initialSquads={squads}
    />
  );
}
