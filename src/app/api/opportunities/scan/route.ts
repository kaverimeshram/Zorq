import { NextResponse } from "next/server";
import { recordScoutProposalReport } from "@/lib/agents/graph";
import { runScoutDiscovery } from "@/lib/agents/scout";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { createProposalRecord } from "@/lib/db/intelligence-repo";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { apiErrorResponse, ScanOpportunitiesBodySchema } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let rawBody: unknown = {};
  try {
    const text = await request.text();
    if (text.trim().length > 0) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON");
  }

  const parsed = ScanOpportunitiesBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid opportunity scan parameters", {
      issues: parsed.error.issues,
    });
  }

  try {
    const overview = await getCommitteeOverview();
    const result = await runScoutDiscovery({
      committeeId: overview.committee.id,
      policy: overview.activePolicy,
      coingecko: getCoinGeckoClient(),
      maxCandidates: parsed.data.maxCandidates,
      forceRefresh: true,
    });

    if (!result.ok) {
      return apiErrorResponse(
        502,
        "ERR_UPSTREAM_DATA",
        result.error?.message ?? "CoinGecko unavailable during opportunity scan",
        { upstreamCode: result.error?.code }
      );
    }

    let promotedProposal = null;
    if (parsed.data.promoteTopCandidate && result.opportunities[0]) {
      const opp = result.opportunities[0];
      promotedProposal = await createProposalRecord({
        committeeId: overview.committee.id,
        policyVersionId: overview.activePolicy.id,
        opportunityId: opp.id,
        coingeckoId: opp.coingeckoId,
        tokenAddress: opp.tokenAddress ?? `unavailable:coingecko:${opp.coingeckoId}`,
        tokenSymbol: opp.tokenSymbol,
        tokenName: opp.tokenName,
        proposedAmountUsd: opp.suggestedAmountUsd,
        discoveryReason: opp.discoveryReason,
        discoveryScore: opp.discoveryScore,
      });

      await recordScoutProposalReport({
        proposal: promotedProposal,
        modelId: result.modelId,
        signalType: opp.signalType,
        marketSnapshot: opp.marketSnapshot as unknown as Record<string, unknown>,
      });
    }

    return NextResponse.json(
      {
        dataSource: overview.dataSource,
        opportunities: result.opportunities,
        candidates: result.candidates,
        promotedProposal,
        modelId: result.modelId,
        fetchedAt: result.fetchedAt,
        endpointRefs: result.endpointRefs,
      },
      { status: 201 }
    );
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Opportunity scan failed"
    );
  }
}
