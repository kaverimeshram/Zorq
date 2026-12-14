import { NextResponse } from "next/server";
import { z } from "zod";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { listTransactions } from "@/lib/db/governance-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const proposalId = url.searchParams.get("proposalId") ?? undefined;
    if (proposalId && !UuidSchema.safeParse(proposalId).success) {
      return apiErrorResponse(400, "ERR_VALIDATION", "proposalId must be a valid UUID.");
    }
    const limitParam = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, Math.trunc(limitParam))) : 50;

    const overview = await getCommitteeOverview();
    const transactions = await listTransactions({
      committeeId: overview.committee.id,
      proposalId,
      limit,
    });

    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      transactions,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to list transactions"
    );
  }
}
