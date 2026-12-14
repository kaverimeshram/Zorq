import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getDailySpentUsd, listApprovalRequests } from "@/lib/db/governance-repo";
import { listAgentExecutions, listOpportunities } from "@/lib/db/intelligence-repo";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { createDevnetConnection, fetchTreasurySnapshot } from "@/lib/solana/connection";
import { inspectSquadsMultisig } from "@/lib/solana/squads";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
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
    // Non-fatal
  }

  const [snapshot, opportunities, approvals, executions, dailySpentUsd, squadsStatus] =
    await Promise.all([
      fetchTreasurySnapshot({
        multisigVaultAddress: overview.committee.treasuryAddress,
        restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
        stablecoinMint: overview.committee.baseStablecoinMint,
        knownTokens: overview.activePolicy.approvedTokens,
        connection,
        usdPricesByCoingeckoId: cgPrices,
      }),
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
