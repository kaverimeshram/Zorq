import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { recordVoteAndAdvance } from "@/lib/db/governance-repo";
import { getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";
import { apiErrorResponse, ProposalRejectBodySchema } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Proposal ID must be a valid UUID.");
  }

  let rawText = "";
  let jsonBody: unknown;
  try {
    rawText = await request.text();
    jsonBody = JSON.parse(rawText);
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }

  const parsed = ProposalRejectBodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Rejection reason is required.", {
      issues: parsed.error.issues,
    });
  }

  try {
    const [overview, bundle] = await Promise.all([
      getCommitteeOverview(),
      getCommitteeProposalBundle(id),
    ]);
    if (!bundle) {
      return apiErrorResponse(404, "ERR_NOT_FOUND", `Proposal ${id} not found.`);
    }

    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "REJECT_PROPOSAL",
      targetId: id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;

    if (["executed", "rejected"].includes(bundle.proposal.status)) {
      return apiErrorResponse(
        409,
        "ERR_INVALID_STATE",
        `Proposal already in terminal status "${bundle.proposal.status}".`
      );
    }

    const hasConfirmedOrSubmittedTx = bundle.transactions.some((t) =>
      ["submitted", "confirmed"].includes(t.status)
    );
    if (hasConfirmedOrSubmittedTx) {
      return apiErrorResponse(
        409,
        "ERR_INVALID_STATE",
        "Cannot reject a proposal with a submitted or confirmed Devnet transaction."
      );
    }

    const result = await recordVoteAndAdvance({
      committeeId: overview.committee.id,
      proposalId: id,
      member: auth.ctx.member,
      decision: "reject",
      comment: parsed.data.reason,
      walletSignature: auth.ctx.signature,
      requiredSigners: bundle.approvalRequest?.requiredSigners ?? 1,
      members: overview.members,
    });

    const updatedBundle = await getCommitteeProposalBundle(id);
    return NextResponse.json({
      proposalStatus: result.proposalStatus,
      vote: result.vote,
      bundle: updatedBundle,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to reject proposal"
    );
  }
}
