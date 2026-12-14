import { NextResponse } from "next/server";
import { z } from "zod";
import { recordScoutProposalReport } from "@/lib/agents/graph";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { createProposalRecord, getOpportunityById } from "@/lib/db/intelligence-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();
const BodySchema = z.object({
  proposedAmountUsd: z.number().min(0.01).max(1_000_000).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Opportunity ID must be a valid UUID.");
  }

  let rawText = "";
  let body: z.infer<typeof BodySchema> = {};
  try {
    rawText = await request.text();
    if (rawText.trim()) {
      const parsed = BodySchema.safeParse(JSON.parse(rawText));
      if (!parsed.success) {
        return apiErrorResponse(400, "ERR_VALIDATION", "Invalid proposal override payload.");
      }
      body = parsed.data;
    }
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }

  try {
    const [overview, opportunity] = await Promise.all([
      getCommitteeOverview(),
      getOpportunityById(id),
    ]);
    if (!opportunity) {
      return apiErrorResponse(404, "ERR_NOT_FOUND", `Opportunity ${id} not found.`);
    }

    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "CREATE_PROPOSAL",
      targetId: id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;

    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      opportunityId: opportunity.id,
      coingeckoId: opportunity.coingeckoId,
      tokenAddress:
        opportunity.tokenAddress ?? `unavailable:coingecko:${opportunity.coingeckoId}`,
      tokenSymbol: opportunity.tokenSymbol,
      tokenName: opportunity.tokenName,
      proposedAmountUsd: body.proposedAmountUsd ?? opportunity.suggestedAmountUsd,
      discoveryReason: opportunity.discoveryReason,
      discoveryScore: opportunity.discoveryScore,
    });

    await recordScoutProposalReport({
      proposal,
      signalType: opportunity.signalType,
      marketSnapshot: opportunity.marketSnapshot as unknown as Record<string, unknown>,
    });

    return NextResponse.json({ proposal }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to promote opportunity to proposal"
    );
  }
}
