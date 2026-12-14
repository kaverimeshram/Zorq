import { NextResponse } from "next/server";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { updateCommitteeSettings } from "@/lib/db/governance-repo";
import { apiErrorResponse, UpdateCommitteeBodySchema } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const overview = await getCommitteeOverview();
    return NextResponse.json(overview);
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "ERR_COMMITTEE_FETCH",
          message: error instanceof Error ? error.message : "Failed to load committee overview",
        },
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  let rawText = "";
  let jsonBody: unknown;
  try {
    rawText = await request.text();
    jsonBody = JSON.parse(rawText);
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }

  const parsed = UpdateCommitteeBodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid committee update payload.", {
      issues: parsed.error.issues,
    });
  }

  try {
    const overview = await getCommitteeOverview();
    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "UPDATE_COMMITTEE",
      targetId: overview.committee.id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair"],
    });
    if (!auth.ok) return auth.response;

    const updated = await updateCommitteeSettings({
      committeeId: overview.committee.id,
      ...parsed.data,
      actor: auth.ctx.walletAddress,
    });

    return NextResponse.json({
      committee: updated,
      updatedBy: auth.ctx.member.displayName,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to update committee settings"
    );
  }
}
