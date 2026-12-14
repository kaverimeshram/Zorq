import { NextResponse } from "next/server";
import { z } from "zod";
import { listAuditEvents, verifyCommitteeAuditChain } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getTransactionById } from "@/lib/db/governance-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Transaction ID must be a valid UUID.");
  }

  try {
    const [overview, transaction] = await Promise.all([
      getCommitteeOverview(),
      getTransactionById(id),
    ]);
    if (!transaction) {
      return apiErrorResponse(404, "ERR_NOT_FOUND", `Transaction ${id} not found.`);
    }

    const [proposalAudit, auditChainValid] = await Promise.all([
      listAuditEvents({
        committeeId: overview.committee.id,
        proposalId: transaction.proposalId,
        limit: 100,
      }),
      verifyCommitteeAuditChain(overview.committee.id),
    ]);

    return NextResponse.json({
      transaction,
      auditEvents: proposalAudit,
      auditChainValid,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to fetch transaction status"
    );
  }
}
