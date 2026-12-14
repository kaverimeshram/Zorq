import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import {
  clearVotesForProposal,
  createOrReplaceApprovalRequest,
  getDailySpentUsd,
} from "@/lib/db/governance-repo";
import {
  getCommitteeProposalBundle,
  updateProposalStatus,
} from "@/lib/db/intelligence-repo";
import { evaluateFreshness, getCoinGeckoClient } from "@/lib/market/coingecko";
import { evaluateTreasuryPolicy } from "@/lib/policy/engine";
import { apiErrorResponse } from "@/lib/schemas/api";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";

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
  try {
    rawText = await request.text();
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Failed to read request body.");
  }

  try {
    const [overview, bundle] = await Promise.all([
      getCommitteeOverview(),
      getCommitteeProposalBundle(id),
    ]);
    if (!bundle) {
      return apiErrorResponse(404, "ERR_NOT_FOUND", `Proposal ${id} not found.`);
    }

    const auth = await authorizeMemberHeaders({
      headers: request.headers,
      committeeId: overview.committee.id,
      action: "SUBMIT_FOR_APPROVAL",
      targetId: id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;

    if (!bundle.treasurerProposal) {
      return apiErrorResponse(
        409,
        "ERR_INVALID_STATE",
        "Run committee deliberation (including Treasurer preparation) before submitting for approval."
      );
    }

    if (
      ["executed", "rejected", "blocked_by_risk", "executing", "failed"].includes(
        bundle.proposal.status
      ) ||
      bundle.transactions.some((t) =>
        ["prepared", "pending_signatures", "submitted", "confirmed"].includes(t.status)
      )
    ) {
      return apiErrorResponse(
        409,
        "ERR_INVALID_STATE",
        `Proposal in status "${bundle.proposal.status}" with existing execution state cannot be re-submitted for approval.`
      );
    }

    let marketPriceUsd = bundle.treasurerProposal.marketPriceUsd ?? null;
    let marketPriceObservedAt = bundle.treasurerProposal.marketPriceObservedAt ?? null;
    const isStale =
      !marketPriceObservedAt ||
      evaluateFreshness(marketPriceObservedAt, overview.activePolicy.maxPriceAgeSeconds) !==
        "available";

    const cgPrices: Record<string, number> = {};
    if ((!marketPriceUsd || isStale) && bundle.proposal.coingeckoId) {
      const ids = Array.from(
        new Set([
          "solana",
          bundle.proposal.coingeckoId,
          ...overview.activePolicy.approvedTokens.map((t) => t.coingeckoId),
        ])
      );
      const spot = await getCoinGeckoClient().getSimplePrice(ids, true);
      if (spot.data) {
        for (const [k, v] of Object.entries(spot.data)) {
          if (typeof v?.usd === "number" && v.usd > 0) cgPrices[k] = v.usd;
        }
      }
      const entry = spot.data?.[bundle.proposal.coingeckoId];
      marketPriceUsd = typeof entry?.usd === "number" ? entry.usd : null;
      marketPriceObservedAt =
        typeof entry?.last_updated_at === "number" && entry.last_updated_at > 0
          ? new Date(entry.last_updated_at * 1000).toISOString()
          : spot.observedAt;
    } else if (bundle.proposal.coingeckoId && marketPriceUsd) {
      cgPrices[bundle.proposal.coingeckoId] = marketPriceUsd;
    }

    const [snapshot, dailySpentUsd] = await Promise.all([
      fetchTreasurySnapshot({
        multisigVaultAddress: overview.committee.treasuryAddress,
        restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
        stablecoinMint: overview.committee.baseStablecoinMint,
        knownTokens: overview.activePolicy.approvedTokens,
        usdPricesByCoingeckoId: cgPrices,
      }),
      getDailySpentUsd(overview.committee.id),
    ]);

    const existingTokenUsd =
      (snapshot.multisigVault.tokens.find((t) => t.mint === bundle.proposal.tokenAddress)
        ?.usdValue ?? 0) +
      (snapshot.restrictedExecutionAccount.tokens.find(
        (t) => t.mint === bundle.proposal.tokenAddress
      )?.usdValue ?? 0);

    const evaluation = evaluateTreasuryPolicy({
      amountUsd: bundle.treasurerProposal.proposedAllocationUsd,
      network: snapshot.network,
      tokenAddress: bundle.proposal.tokenAddress,
      coingeckoId: bundle.proposal.coingeckoId,
      routeId: bundle.treasurerProposal.routeId,
      policy: overview.activePolicy,
      treasurySnapshot: snapshot,
      dailySpentUsd,
      riskAssessment: bundle.riskAssessment,
      marketPriceUsd,
      marketPriceObservedAt,
      slippageBps: bundle.treasurerProposal.estimatedSlippageBps,
      existingTokenUsd,
    });

    if (evaluation.decision === "BLOCKED") {
      return apiErrorResponse(
        422,
        "ERR_POLICY_VIOLATION",
        `Policy v${overview.activePolicy.version} blocked submission: ${evaluation.violations.join(
          ", "
        )}`,
        { evaluation }
      );
    }

    await clearVotesForProposal(id);
    const approvalRequest = await createOrReplaceApprovalRequest({
      committeeId: overview.committee.id,
      proposalId: id,
      policyVersionId: overview.activePolicy.id,
      autonomyTier: evaluation.tier,
      requiredSigners: evaluation.requiredSigners,
      requestedAmountUsd: bundle.treasurerProposal.proposedAllocationUsd,
      policyDecision: evaluation.decision,
      policyReasons: evaluation.rules.map((r) => `${r.rule}: ${r.message}`),
    });

    const nextStatus = evaluation.decision === "ALLOWED" ? "approved_auto" : "awaiting_approval";
    await updateProposalStatus({
      proposalId: id,
      toStatus: nextStatus,
      changedBy: auth.ctx.walletAddress,
      autonomyTier: evaluation.tier,
      reason: `Submitted for governance under Policy v${overview.activePolicy.version} (${evaluation.decision}).`,
    });

    const updatedBundle = await getCommitteeProposalBundle(id);
    return NextResponse.json({
      evaluation,
      approvalRequest,
      bundle: updatedBundle,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to submit proposal for approval"
    );
  }
}
