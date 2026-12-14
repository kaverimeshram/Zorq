import { NextResponse } from "next/server";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { listApprovalRequests, listTransactions } from "@/lib/db/governance-repo";
import { listProposals } from "@/lib/db/intelligence-repo";
import { createDevnetConnection } from "@/lib/solana/connection";
import { inspectSquadsMultisig } from "@/lib/solana/squads";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const overview = await getCommitteeOverview();
    const connection = createDevnetConnection();

    const [approvalRequests, proposals, transactions, squadsStatus] = await Promise.all([
      listApprovalRequests({ committeeId: overview.committee.id, limit: 50 }),
      listProposals({ committeeId: overview.committee.id, limit: 50 }),
      listTransactions({ committeeId: overview.committee.id, limit: 50 }),
      inspectSquadsMultisig({
        multisigAddress: overview.committee.multisigAddress,
        connection,
      }),
    ]);

    return NextResponse.json({
      dataSource: overview.dataSource,
      committee: overview.committee,
      activePolicy: overview.activePolicy,
      members: overview.members,
      approvalRequests,
      proposals,
      transactions,
      squadsStatus,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to load governance state"
    );
  }
}
