import { NextResponse } from "next/server";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { createPolicyVersion, listPolicies } from "@/lib/db/governance-repo";
import { apiErrorResponse, UpdatePolicyBodySchema } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const overview = await getCommitteeOverview();
    const policies = await listPolicies(overview.committee.id);
    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      activePolicy: overview.activePolicy,
      policies,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to load treasury policies"
    );
  }
}

export async function POST(request: Request) {
  let rawText = "";
  let jsonBody: unknown;
  try {
    rawText = await request.text();
    jsonBody = JSON.parse(rawText);
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }

  const parsed = UpdatePolicyBodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid treasury policy configuration.", {
      issues: parsed.error.issues,
    });
  }

  try {
    const overview = await getCommitteeOverview();
    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "UPDATE_POLICY",
      targetId: overview.committee.id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair"],
    });
    if (!auth.ok) return auth.response;

    const created = await createPolicyVersion({
      committeeId: overview.committee.id,
      createdBy: auth.ctx.walletAddress,
      ...parsed.data,
    });

    return NextResponse.json({ policy: created }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to publish new policy version"
    );
  }
}
