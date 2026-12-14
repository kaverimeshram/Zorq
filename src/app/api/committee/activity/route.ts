import { NextResponse } from "next/server";
import { listAuditEvents } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, Math.trunc(limitParam))) : 50;

    const overview = await getCommitteeOverview();
    const events = await listAuditEvents({
      committeeId: overview.committee.id,
      limit,
    });

    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      events,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to load committee activity"
    );
  }
}
