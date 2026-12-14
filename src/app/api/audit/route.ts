import { NextResponse } from "next/server";
import { listAuditEvents, verifyCommitteeAuditChain } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { apiErrorResponse } from "@/lib/schemas/api";
import { z } from "zod";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const proposalId = url.searchParams.get("proposalId") ?? undefined;
    if (proposalId && !UuidSchema.safeParse(proposalId).success) {
      return apiErrorResponse(400, "ERR_VALIDATION", "proposalId must be a valid UUID.");
    }
    const eventTypeFilter = url.searchParams.get("eventType")?.trim() ?? undefined;
    const limitParam = Number(url.searchParams.get("limit") ?? "100");
    const limit = Number.isFinite(limitParam) ? Math.min(500, Math.max(1, Math.trunc(limitParam))) : 100;

    const overview = await getCommitteeOverview();
    const [allEvents, chainValid] = await Promise.all([
      listAuditEvents({
        committeeId: overview.committee.id,
        proposalId,
        limit,
      }),
      verifyCommitteeAuditChain(overview.committee.id),
    ]);

    const filteredEvents = eventTypeFilter
      ? allEvents.filter((e) => e.eventType === eventTypeFilter)
      : allEvents;

    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      chainValid,
      events: filteredEvents,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to fetch audit log"
    );
  }
}
