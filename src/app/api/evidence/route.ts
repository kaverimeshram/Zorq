import { NextResponse } from "next/server";
import { z } from "zod";
import { listEvidenceSnapshots } from "@/lib/db/intelligence-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const proposalId = url.searchParams.get("proposalId") ?? undefined;
    const opportunityId = url.searchParams.get("opportunityId") ?? undefined;

    if (proposalId && !UuidSchema.safeParse(proposalId).success) {
      return apiErrorResponse(400, "ERR_VALIDATION", "proposalId must be a valid UUID");
    }
    if (opportunityId && !UuidSchema.safeParse(opportunityId).success) {
      return apiErrorResponse(400, "ERR_VALIDATION", "opportunityId must be a valid UUID");
    }

    const evidenceSnapshots = await listEvidenceSnapshots({
      proposalId,
      opportunityId,
      limit: 100,
    });

    return NextResponse.json({ evidenceSnapshots });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to retrieve evidence snapshots"
    );
  }
}
