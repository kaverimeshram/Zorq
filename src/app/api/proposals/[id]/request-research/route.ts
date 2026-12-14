import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { recordVoteAndAdvance } from "@/lib/db/governance-repo";
import { getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();
const BodySchema = z.object({
  comment: z.string().trim().min(3).max(500).default("Chairperson requested additional evidence."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Proposal ID must be a valid UUID.");
  }

  let rawText = "";
  let comment = "Committee member requested additional research.";
  try {
    rawText = await request.text();
    if (rawText.trim()) {
      const parsed = BodySchema.safeParse(JSON.parse(rawText));
      if (!parsed.success) {
        return apiErrorResponse(400, "ERR_VALIDATION", "Invalid request-research payload.");
      }
      comment = parsed.data.comment;
    }
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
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
      action: "REQUEST_RESEARCH",
      targetId: id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;

    if (
      ["executed", "rejected"].includes(bundle.proposal.status) ||
      bundle.transactions.some((t) => ["submitted", "confirmed"].includes(t.status))
    ) {
      return apiErrorResponse(
        409,
        "ERR_INVALID_STATE",
        `Cannot request more research for "${bundle.proposal.status}" proposal.`
      );
    }

    const result = await recordVoteAndAdvance({
      committeeId: overview.committee.id,
      proposalId: id,
      member: auth.ctx.member,
      decision: "request_research",
      comment,
      walletSignature: auth.ctx.signature,
      requiredSigners: bundle.approvalRequest?.requiredSigners ?? 1,
      members: overview.members,
    });

    const updatedBundle = await getCommitteeProposalBundle(id);
    return NextResponse.json({
      proposalStatus: result.proposalStatus,
      bundle: updatedBundle,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to mark proposal for more research"
    );
  }
}
