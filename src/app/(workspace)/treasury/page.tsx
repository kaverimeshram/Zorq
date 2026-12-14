import { TreasuryClient } from "@/components/treasury/TreasuryClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getDailySpentUsd, listPolicies } from "@/lib/db/governance-repo";
import { loadSpotUsdPrices } from "@/lib/market/spot-prices";
import { createDevnetConnection, fetchTreasurySnapshot } from "@/lib/solana/connection";
import { inspectSquadsMultisig } from "@/lib/solana/squads";

export const dynamic = "force-dynamic";

export default async function TreasuryPage() {
  const overview = await getCommitteeOverview();
  const connection = createDevnetConnection();

  const spotPrices = loadSpotUsdPrices(overview.activePolicy.approvedTokens);

  const [snapshot, policies, dailySpentUsd, squads] = await Promise.all([
    spotPrices.then((usdPricesByCoingeckoId) =>
      fetchTreasurySnapshot({
        multisigVaultAddress: overview.committee.treasuryAddress,
        restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
        stablecoinMint: overview.committee.baseStablecoinMint,
        knownTokens: overview.activePolicy.approvedTokens,
        connection,
        usdPricesByCoingeckoId,
      })
    ),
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
