import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runAutopilotCycle } from "@/lib/agents/autopilot";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { listAuditEvents } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Scheduled run (Vercel Cron, Bearer CRON_SECRET) or, without it, the recent run log. */
export async function GET(request: Request) {
  try {
    if (isCronRequest(request)) {
      return NextResponse.json({ run: await runAutopilotCycle("schedule") });
    }
    const overview = await getCommitteeOverview();
    const events = await listAuditEvents({ committeeId: overview.committee.id, limit: 200 });
    const runs = events
      .filter((e) => e.eventType === "AUTOPILOT_RUN")
      .map((e) => e.eventData)
      .slice(0, 20);
    return NextResponse.json({
      mandate: {
        autoExecutionEnabled: overview.activePolicy.autoExecutionEnabled,
        smallAutoLimitUsd: overview.activePolicy.smallAutoLimitUsd,
        mediumChairLimitUsd: overview.activePolicy.mediumChairLimitUsd,
        spendingLimitAddress: process.env.SQUADS_SPENDING_LIMIT_ADDRESS ?? null,
        scheduled: Boolean(process.env.CRON_SECRET),
      },
      runs,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to read autopilot runs"
    );
  }
}

/** Manual run, signed by a Chair or Signer wallet. */
export async function POST(request: Request) {
  const rawText = await request.text();
  try {
    const overview = await getCommitteeOverview();
    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "RUN_AUTOPILOT",
      targetId: overview.committee.id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;
    return NextResponse.json({ run: await runAutopilotCycle("manual") }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Autopilot run failed"
    );
  }
}
