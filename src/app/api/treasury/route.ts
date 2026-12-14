import { NextResponse } from "next/server";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const overview = await getCommitteeOverview();
    const snapshot = await fetchTreasurySnapshot({
      multisigVaultAddress: overview.committee.treasuryAddress,
      restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
      stablecoinMint: overview.committee.baseStablecoinMint,
      knownTokens: overview.activePolicy.approvedTokens,
    });

    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      committeeName: overview.committee.name,
      activePolicyVersion: overview.activePolicy.version,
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
