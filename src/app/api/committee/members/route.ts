import { NextResponse } from "next/server";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { isProductionRuntime } from "@/lib/config/deployment";
import { parseServerEnv } from "@/lib/config/env";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { addOrUpdateCommitteeMember } from "@/lib/db/governance-repo";
import { apiErrorResponse, UpsertMemberBodySchema } from "@/lib/schemas/api";
import type { Member } from "@/types/domain";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const overview = await getCommitteeOverview();
    return NextResponse.json({
      dataSource: overview.dataSource,
      committeeId: overview.committee.id,
      members: overview.members,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to list committee members"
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

  const parsed = UpsertMemberBodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid committee member payload.", {
      issues: parsed.error.issues,
    });
  }

  try {
    const overview = await getCommitteeOverview();
    const env = parseServerEnv();
    const hasExistingChair = overview.members.some((m) => m.isActive && m.role === "chair");

    // Guarded one-time Chair bootstrap when roster has zero active chairs:
    // caller must prove Ed25519 possession of the new Chair wallet itself
    // and match BOOTSTRAP_CHAIR_WALLET, which production requires.
    let effectiveMembers: Member[] = overview.members;
    if (!hasExistingChair && parsed.data.role === "chair") {
      if (!env.bootstrapChairWallet && isProductionRuntime()) {
        return apiErrorResponse(
          403,
          "ERR_FORBIDDEN_ROLE",
          "Set BOOTSTRAP_CHAIR_WALLET before registering the first Chair in production."
        );
      }
      if (env.bootstrapChairWallet && parsed.data.walletAddress !== env.bootstrapChairWallet) {
        return apiErrorResponse(
          403,
          "ERR_FORBIDDEN_ROLE",
          "Initial Chair bootstrap must match BOOTSTRAP_CHAIR_WALLET."
        );
      }
      effectiveMembers = [
        {
          id: "bootstrap-pending",
          committeeId: overview.committee.id,
          walletAddress: parsed.data.walletAddress,
          displayName: parsed.data.displayName,
          role: "chair",
          isActive: true,
          createdAt: new Date().toISOString(),
        },
      ];
    }

    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "MANAGE_MEMBER",
      targetId: parsed.data.walletAddress,
      rawBody: rawText,
      members: effectiveMembers,
      allowedRoles: ["chair"],
    });
    if (!auth.ok) return auth.response;

    const member = await addOrUpdateCommitteeMember({
      committeeId: overview.committee.id,
      walletAddress: parsed.data.walletAddress,
      displayName: parsed.data.displayName,
      role: parsed.data.role,
      isActive: parsed.data.isActive,
      actor: auth.ctx.walletAddress,
    });

    return NextResponse.json({ member }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to add or update committee member"
    );
  }
}
