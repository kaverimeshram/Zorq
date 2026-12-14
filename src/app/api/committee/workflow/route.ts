import { NextResponse } from "next/server";
import {
  DELIBERABLE_STATUSES,
  InvalidProposalStateError,
  recordScoutProposalReport,
  runDeliberationWorkflow,
  runFullCommitteePipeline,
} from "@/lib/agents/graph";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import {
  createProposalRecord,
  getCommitteeProposalBundle,
  getOpportunityById,
} from "@/lib/db/intelligence-repo";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { apiErrorResponse, RunCommitteeWorkflowBodySchema } from "@/lib/schemas/api";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";
// Agent chains make several model calls (20s timeout each) plus market and RPC reads.
export const maxDuration = 300;

function isUpstreamMarketError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("coingecko") ||
    lower.includes("rate limit") ||
    lower.includes("timed out") ||
    lower.includes("fetch failed")
  );
}

export async function POST(request: Request) {
  let rawText = "";
  let rawBody: unknown = {};
  try {
    rawText = await request.text();
    if (rawText.trim().length > 0) {
      rawBody = JSON.parse(rawText);
    }
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON");
  }

  const parsed = RunCommitteeWorkflowBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid committee workflow payload", {
      issues: parsed.error.issues,
    });
  }

  try {
    const overview = await getCommitteeOverview();
    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "RUN_WORKFLOW",
      targetId: parsed.data.proposalId ?? overview.committee.id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;

    const treasurySnapshot = await fetchTreasurySnapshot({
      multisigVaultAddress: overview.committee.treasuryAddress,
      restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
      stablecoinMint: overview.committee.baseStablecoinMint,
      knownTokens: overview.activePolicy.approvedTokens,
    });
    const coingecko = getCoinGeckoClient();

    // Case 1: Re-run / advance workflow on existing proposal
    if (parsed.data.proposalId) {
      const existing = await getCommitteeProposalBundle(parsed.data.proposalId);
      if (!existing) {
        return apiErrorResponse(
          404,
          "ERR_NOT_FOUND",
          `Proposal ${parsed.data.proposalId} not found`
        );
      }

      if (!DELIBERABLE_STATUSES.includes(existing.proposal.status)) {
        return apiErrorResponse(
          409,
          "ERR_INVALID_STATE",
          `Proposal in status '${existing.proposal.status}' cannot be re-deliberated.`
        );
      }

      const out = await runDeliberationWorkflow({
        proposal: existing.proposal,
        policy: overview.activePolicy,
        treasurySnapshot,
        coingecko,
        proposedAmountUsdOverride: parsed.data.proposedAmountUsd,
        forceRefresh: parsed.data.forceRefresh,
      });

      return NextResponse.json({
        proposal: out.bundle.proposal,
        bundle: out.bundle,
        trace: out.trace,
        terminalStatus: out.terminalStatus,
      });
    }

    // Case 2: Start workflow from an existing discovered Opportunity or explicit CoinGecko ID
    if (parsed.data.opportunityId || parsed.data.coingeckoId) {
      const opp = parsed.data.opportunityId
        ? await getOpportunityById(parsed.data.opportunityId)
        : null;

      if (parsed.data.opportunityId && !opp) {
        return apiErrorResponse(
          404,
          "ERR_NOT_FOUND",
          `Opportunity ${parsed.data.opportunityId} not found`
        );
      }

      const coingeckoId = parsed.data.coingeckoId ?? opp!.coingeckoId;
      const symbol = (parsed.data.tokenSymbol ?? opp?.tokenSymbol ?? coingeckoId).toUpperCase();
      const name = parsed.data.tokenName ?? opp?.tokenName ?? coingeckoId;
      const tokenAddress =
        parsed.data.tokenAddress ??
        opp?.tokenAddress ??
        `unavailable:coingecko:${coingeckoId}`;

      const proposal = await createProposalRecord({
        committeeId: overview.committee.id,
        policyVersionId: overview.activePolicy.id,
        opportunityId: opp?.id ?? null,
        coingeckoId,
        tokenAddress,
        tokenSymbol: symbol,
        tokenName: name,
        proposedAmountUsd: parsed.data.proposedAmountUsd ?? opp?.suggestedAmountUsd ?? 20,
        discoveryReason:
          parsed.data.discoveryReason ??
          opp?.discoveryReason ??
          `Submitted ${name} (${symbol}) directly to committee workflow for CoinGecko due diligence.`,
        discoveryScore: opp?.discoveryScore ?? 55,
      });

      await recordScoutProposalReport({
        proposal,
        signalType: opp?.signalType ?? "WORKFLOW_ENTRY",
        marketSnapshot: (opp?.marketSnapshot ?? {}) as Record<string, unknown>,
      });

      const out = await runDeliberationWorkflow({
        proposal,
        policy: overview.activePolicy,
        treasurySnapshot,
        coingecko,
        forceRefresh: parsed.data.forceRefresh,
      });

      return NextResponse.json(
        {
          proposal: out.bundle.proposal,
          bundle: out.bundle,
          trace: out.trace,
          terminalStatus: out.terminalStatus,
        },
        { status: 201 }
      );
    }

    // Case 3: End-to-end Scout -> Analyst -> Risk -> PolicyGate -> Treasurer pipeline
    const out = await runFullCommitteePipeline({
      committeeId: overview.committee.id,
      policy: overview.activePolicy,
      treasurySnapshot,
      coingecko,
      proposedAmountUsd: parsed.data.proposedAmountUsd,
      maxCandidates: parsed.data.maxCandidates,
      forceRefresh: parsed.data.forceRefresh,
    });

    return NextResponse.json(
      {
        proposal: out.bundle.proposal,
        bundle: out.bundle,
        trace: out.trace,
        terminalStatus: out.terminalStatus,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof InvalidProposalStateError) {
      return apiErrorResponse(409, "ERR_INVALID_STATE", error.message);
    }
    const message = error instanceof Error ? error.message : "Committee workflow failed";
    const upstream = isUpstreamMarketError(message);
    return apiErrorResponse(
      upstream ? 502 : 500,
      upstream ? "ERR_UPSTREAM_DATA" : "ERR_WORKFLOW_FAILED",
      message
    );
  }
}
