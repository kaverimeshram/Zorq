import { NextResponse } from "next/server";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { listEvidenceSnapshots, listOpportunities } from "@/lib/db/intelligence-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") ?? "25");
    const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.floor(limitParam))) : 25;

    const overview = await getCommitteeOverview();
    const opportunities = await listOpportunities(overview.committee.id, limit);

    const evidenceByOpportunity = await Promise.all(
      opportunities.map(async (opp) => ({
        opportunityId: opp.id,
        evidence: await listEvidenceSnapshots({ opportunityId: opp.id, limit: 10 }),
      }))
    );

    const evidenceMap = Object.fromEntries(
      evidenceByOpportunity.map((item) => [item.opportunityId, item.evidence])
    );

    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      opportunities,
      evidenceByOpportunity: evidenceMap,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to fetch market opportunities"
    );
  }
}
