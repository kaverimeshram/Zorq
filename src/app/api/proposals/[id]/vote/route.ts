import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeMemberHeaders } from "@/lib/auth/route-guard";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getDailySpentUsd, recordVoteAndAdvance } from "@/lib/db/governance-repo";
import { getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";
import { evaluateFreshness, getCoinGeckoClient } from "@/lib/market/coingecko";
import { evaluateTreasuryPolicy } from "@/lib/policy/engine";
import { apiErrorResponse, ProposalVoteBodySchema } from "@/lib/schemas/api";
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
  let jsonBody: unknown;
  try {
    rawText = await request.text();
    jsonBody = JSON.parse(rawText);
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }

  const parsed = ProposalVoteBodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid governance vote payload.", {
      issues: parsed.error.issues,
    });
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
      action: "VOTE_PROPOSAL",
      targetId: id,
      rawBody: rawText,
      members: overview.members,
      allowedRoles: ["chair", "signer"],
    });
    if (!auth.ok) return auth.response;

    if (bundle.proposal.status !== "awaiting_approval" || !bundle.treasurerProposal) {
      return apiErrorResponse(
        409,
        "ERR_INVALID_STATE",
        `Proposal in status "${bundle.proposal.status}" cannot receive governance votes (must be awaiting_approval with Treasurer preparation).`
      );
    }

    if (bundle.approvalRequest && bundle.approvalRequest.status !== "pending") {
      return apiErrorResponse(
        409,
        "ERR_INVALID_STATE",
        `Approval request is already "${bundle.approvalRequest.status}".`
      );
    }

    const effectiveAmountUsd = bundle.treasurerProposal.proposedAllocationUsd;
    let requiredSigners = Math.max(1, bundle.approvalRequest?.requiredSigners ?? 1);

    if (parsed.data.decision === "approve") {
      let marketPriceUsd = bundle.treasurerProposal.marketPriceUsd ?? null;
      let marketPriceObservedAt = bundle.treasurerProposal.marketPriceObservedAt ?? null;

      const storedStale =
        !marketPriceObservedAt ||
        evaluateFreshness(marketPriceObservedAt, overview.activePolicy.maxPriceAgeSeconds) !==
          "available";

      const cgPrices: Record<string, number> = {};
      if ((!marketPriceUsd || storedStale) && bundle.proposal.coingeckoId) {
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

      const policyEval = evaluateTreasuryPolicy({
        amountUsd: effectiveAmountUsd,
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

      if (policyEval.decision === "BLOCKED") {
        return apiErrorResponse(
          422,
          "ERR_POLICY_VIOLATION",
          `Active Policy v${overview.activePolicy.version} blocks approval: ${policyEval.violations.join(
            ", "
          )}`,
          { evaluation: policyEval }
        );
      }

      requiredSigners = Math.max(
        bundle.approvalRequest?.requiredSigners ?? 1,
        policyEval.requiredSigners,
        1
      );
    }

    const result = await recordVoteAndAdvance({
      committeeId: overview.committee.id,
      proposalId: id,
      member: auth.ctx.member,
      decision: parsed.data.decision,
      comment: parsed.data.comment,
      walletSignature: auth.ctx.signature,
      requiredSigners,
      members: overview.members,
    });

    const updatedBundle = await getCommitteeProposalBundle(id);
    return NextResponse.json({
      vote: result.vote,
      collectedApprovals: result.collectedApprovals,
      requiredSigners: result.requiredSigners,
      proposalStatus: result.proposalStatus,
      bundle: updatedBundle,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to record governance vote"
    );
  }
}
