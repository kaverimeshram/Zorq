import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getDailySpentUsd, listApprovalRequests } from "@/lib/db/governance-repo";
import { listAgentExecutions, listOpportunities } from "@/lib/db/intelligence-repo";
import { loadSpotUsdPrices } from "@/lib/market/spot-prices";
import { createDevnetConnection, fetchTreasurySnapshot } from "@/lib/solana/connection";
import { inspectSquadsMultisig } from "@/lib/solana/squads";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const overview = await getCommitteeOverview();
  const connection = createDevnetConnection();

  const spotPrices = loadSpotUsdPrices(overview.activePolicy.approvedTokens);

  const [snapshot, opportunities, approvals, executions, dailySpentUsd, squadsStatus] =
    await Promise.all([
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
      listOpportunities(overview.committee.id, 6),
      listApprovalRequests({ committeeId: overview.committee.id, status: "pending", limit: 10 }),
      listAgentExecutions({ committeeId: overview.committee.id, limit: 8 }),
      getDailySpentUsd(overview.committee.id),
      inspectSquadsMultisig({
        multisigAddress: overview.committee.multisigAddress,
        connection,
      }),
    ]);

  return (
    <DashboardClient
      initialOverview={overview}
      initialSnapshot={snapshot}
      initialOpportunities={opportunities}
      initialPendingApprovals={approvals}
      initialExecutions={executions}
      initialDailySpentUsd={dailySpentUsd}
      initialSquads={squadsStatus}
    />
  );
}
