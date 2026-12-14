import { NextResponse } from "next/server";
import { z } from "zod";
import {
  DELIBERABLE_STATUSES,
  InvalidProposalStateError,
  runDeliberationWorkflow,
} from "@/lib/agents/graph";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { apiErrorResponse, DeliberateProposalBodySchema } from "@/lib/schemas/api";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Proposal ID must be a valid UUID");
  }

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    if (text.trim().length > 0) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON");
  }

  const parsed = DeliberateProposalBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid deliberation parameters", {
      issues: parsed.error.issues,
    });
  }

  try {
    const bundle = await getCommitteeProposalBundle(id);
    if (!bundle) {
      return apiErrorResponse(404, "ERR_NOT_FOUND", `Proposal ${id} not found`);
    }

    if (!DELIBERABLE_STATUSES.includes(bundle.proposal.status)) {
      return apiErrorResponse(
        409,
        "ERR_INVALID_STATE",
        `Proposal in status '${bundle.proposal.status}' cannot be re-deliberated.`
      );
    }

    const overview = await getCommitteeOverview();
    const treasurySnapshot = await fetchTreasurySnapshot({
      multisigVaultAddress: overview.committee.treasuryAddress,
      restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
      stablecoinMint: overview.committee.baseStablecoinMint,
      knownTokens: overview.activePolicy.approvedTokens,
    });

    const workflowOutput = await runDeliberationWorkflow({
      proposal: bundle.proposal,
      policy: overview.activePolicy,
      treasurySnapshot,
      coingecko: getCoinGeckoClient(),
      proposedAmountUsdOverride: parsed.data.proposedAmountUsd,
      forceRefresh: parsed.data.forceRefresh,
    });

    const analystReport =
      workflowOutput.bundle.agentReports
        .filter((r) => r.agentType === "analyst")
        .at(-1) ?? null;
    const riskReport =
      workflowOutput.bundle.agentReports
        .filter((r) => r.agentType === "risk")
        .at(-1) ?? null;

    return NextResponse.json({
      proposal: workflowOutput.bundle.proposal,
      analystReport,
      riskReport,
      riskAssessment: workflowOutput.bundle.riskAssessment,
      treasurerProposal: workflowOutput.bundle.treasurerProposal,
      evidenceSnapshots: workflowOutput.bundle.evidenceSnapshots,
      agentExecutions: workflowOutput.bundle.agentExecutions,
      statusChanges: workflowOutput.bundle.statusChanges,
      trace: workflowOutput.trace,
      terminalStatus: workflowOutput.terminalStatus,
    });
  } catch (error) {
    if (error instanceof InvalidProposalStateError) {
      return apiErrorResponse(409, "ERR_INVALID_STATE", error.message);
    }
    const message = error instanceof Error ? error.message : "Committee deliberation failed";
    const upstream =
      message.toLowerCase().includes("coingecko") || message.toLowerCase().includes("fetch failed");
    return apiErrorResponse(
      upstream ? 502 : 500,
      upstream ? "ERR_UPSTREAM_DATA" : "ERR_WORKFLOW_FAILED",
      message
    );
  }
}
