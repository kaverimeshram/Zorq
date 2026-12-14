import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const overview = await getCommitteeOverview();
  const snapshot = await fetchTreasurySnapshot({
    multisigVaultAddress: overview.committee.treasuryAddress,
    restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
    stablecoinMint: overview.committee.baseStablecoinMint,
    knownTokens: overview.activePolicy.approvedTokens,
  });

  return <DashboardClient initialOverview={overview} initialSnapshot={snapshot} />;
}
