import { NextResponse } from "next/server";
import { z } from "zod";
import { getOpportunityById, listEvidenceSnapshots } from "@/lib/db/intelligence-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Opportunity ID must be a valid UUID.");
  }

  try {
    const opportunity = await getOpportunityById(id);
    if (!opportunity) {
      return apiErrorResponse(404, "ERR_NOT_FOUND", `Opportunity ${id} not found.`);
    }
    const evidenceSnapshots = await listEvidenceSnapshots({ opportunityId: id, limit: 25 });
    return NextResponse.json({
      opportunity,
      evidenceSnapshots,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to load opportunity details"
    );
  }
}
