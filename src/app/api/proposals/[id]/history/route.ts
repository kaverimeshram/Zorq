import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCommitteeAuditChain } from "@/lib/db/audit";
import { getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Proposal ID must be a valid UUID.");
  }

  try {
    const bundle = await getCommitteeProposalBundle(id);
    if (!bundle) {
      return apiErrorResponse(404, "ERR_NOT_FOUND", `Proposal ${id} not found.`);
    }

    const auditChainValid = await verifyCommitteeAuditChain(bundle.proposal.committeeId);

    return NextResponse.json({
      proposalId: id,
      currentStatus: bundle.proposal.status,
      statusChanges: bundle.statusChanges,
      agentExecutions: bundle.agentExecutions,
      votes: bundle.votes,
      approvalRequest: bundle.approvalRequest,
      transactions: bundle.transactions,
      auditEvents: bundle.auditEvents,
      auditChainValid,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to load proposal history"
    );
  }
}
