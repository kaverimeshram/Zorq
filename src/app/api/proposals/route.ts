import { NextResponse } from "next/server";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { recordScoutProposalReport } from "@/lib/agents/graph";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import {
  createProposalRecord,
  getOpportunityById,
  listProposals,
} from "@/lib/db/intelligence-repo";
import { apiErrorResponse, CreateProposalBodySchema } from "@/lib/schemas/api";
import type { ProposalStatus } from "@/types/domain";

export const dynamic = "force-dynamic";

const ALLOWED_STATUS_FILTERS = new Set<ProposalStatus>([
  "discovered",
  "researching",
  "deliberated",
  "needs_more_data",
  "blocked_by_risk",
  "awaiting_approval",
  "approved_auto",
  "approved",
  "rejected",
  "tx_prepared",
  "executing",
  "executed",
  "failed",
]);

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");
    const limitParam = Number(url.searchParams.get("limit") ?? "30");
    const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.floor(limitParam))) : 30;

    if (statusParam && !ALLOWED_STATUS_FILTERS.has(statusParam as ProposalStatus)) {
      return apiErrorResponse(400, "ERR_VALIDATION", `Invalid status filter: ${statusParam}`);
    }

    const overview = await getCommitteeOverview();
    const proposals = await listProposals({
      committeeId: overview.committee.id,
      status: statusParam ? (statusParam as ProposalStatus) : undefined,
      limit,
    });

    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      proposals,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to list proposals"
    );
  }
}

export async function POST(request: Request) {
  let rawText = "";
  let rawBody: unknown;
  try {
    rawText = await request.text();
    rawBody = JSON.parse(rawText);
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON");
  }

  const parsed = CreateProposalBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid proposal payload", {
      issues: parsed.error.issues,
    });
  }

  try {
    const overview = await getCommitteeOverview();
    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "CREATE_PROPOSAL",
      targetId: overview.committee.id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;
    const opportunity = parsed.data.opportunityId
      ? await getOpportunityById(parsed.data.opportunityId)
      : null;

    if (parsed.data.opportunityId && !opportunity) {
      return apiErrorResponse(
        404,
        "ERR_NOT_FOUND",
        `Opportunity ${parsed.data.opportunityId} not found`
      );
    }

    const tokenAddress =
      parsed.data.tokenAddress ??
      opportunity?.tokenAddress ??
      `unavailable:coingecko:${parsed.data.coingeckoId}`;

    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      opportunityId: opportunity?.id ?? null,
      coingeckoId: parsed.data.coingeckoId,
      tokenAddress,
      tokenSymbol: parsed.data.tokenSymbol.toUpperCase(),
      tokenName: parsed.data.tokenName,
      proposedAmountUsd: parsed.data.proposedAmountUsd,
      discoveryReason: parsed.data.discoveryReason,
      discoveryScore: opportunity?.discoveryScore ?? parsed.data.discoveryScore,
    });

    await recordScoutProposalReport({
      proposal,
      signalType: opportunity?.signalType ?? "MANUAL_PROPOSAL",
      marketSnapshot: (opportunity?.marketSnapshot ?? {}) as Record<string, unknown>,
    });

    return NextResponse.json(
      {
        dataSource: overview.dataSource,
        proposal,
      },
      { status: 201 }
    );
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to create proposal"
    );
  }
}
