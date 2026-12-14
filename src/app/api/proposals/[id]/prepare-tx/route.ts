import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { apiErrorResponse, PrepareTransactionBodySchema } from "@/lib/schemas/api";
import {
  ExecutionServiceError,
  prepareProposalTransaction,
} from "@/lib/solana/execution-service";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Proposal ID must be a valid UUID.");
  }

  let rawText = "";
  let jsonBody: unknown = {};
  try {
    rawText = await request.text();
    if (rawText.trim()) jsonBody = JSON.parse(rawText);
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }

  const parsed = PrepareTransactionBodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid prepare-tx payload.", {
      issues: parsed.error.issues,
    });
  }

  try {
    const overview = await getCommitteeOverview();
    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "PREPARE_TX",
      targetId: id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;

    const result = await prepareProposalTransaction({
      proposalId: id,
      routeId: parsed.data.routeId,
      network: parsed.data.network,
      feePayer: parsed.data.feePayer ?? auth.ctx.walletAddress,
      actor: auth.ctx.walletAddress,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof ExecutionServiceError) {
      return apiErrorResponse(err.status, err.code, err.message, err.details);
    }
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      err instanceof Error ? err.message : "Failed to prepare Devnet transaction"
    );
  }
}
