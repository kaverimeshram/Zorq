import { NextResponse } from "next/server";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getDailySpentUsd } from "@/lib/db/governance-repo";
import { getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";
import { evaluateFreshness, getCoinGeckoClient } from "@/lib/market/coingecko";
import { evaluateTreasuryPolicy } from "@/lib/policy/engine";
import { apiErrorResponse, EvaluatePolicyBodySchema } from "@/lib/schemas/api";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let jsonBody: unknown;
  try {
    jsonBody = await request.json();
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }

  const parsed = EvaluatePolicyBodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid policy evaluation request.", {
      issues: parsed.error.issues,
    });
  }

  try {
    const overview = await getCommitteeOverview();
    const policy = overview.activePolicy;
    const bundle = parsed.data.proposalId
      ? await getCommitteeProposalBundle(parsed.data.proposalId)
      : null;

    if (parsed.data.proposalId && !bundle) {
      return apiErrorResponse(404, "ERR_NOT_FOUND", `Proposal ${parsed.data.proposalId} not found.`);
    }

    const amountUsd =
      parsed.data.amountUsd ??
      bundle?.treasurerProposal?.proposedAllocationUsd ??
      bundle?.proposal.proposedAmountUsd;

    const tokenAddress = parsed.data.tokenAddress ?? bundle?.proposal.tokenAddress;
    const coingeckoId = parsed.data.coingeckoId ?? bundle?.proposal.coingeckoId ?? null;
    const routeId =
      parsed.data.routeId ??
      bundle?.treasurerProposal?.routeId ??
      policy.approvedRoutes[0] ??
      "";

    if (!amountUsd || !tokenAddress) {
      return apiErrorResponse(
        400,
        "ERR_VALIDATION",
        "Supply proposalId or explicit amountUsd and tokenAddress."
      );
    }

    let marketPriceUsd = bundle?.treasurerProposal?.marketPriceUsd ?? null;
    let marketPriceObservedAt = bundle?.treasurerProposal?.marketPriceObservedAt ?? null;
    const isStoredStale =
      !marketPriceObservedAt ||
      evaluateFreshness(marketPriceObservedAt, policy.maxPriceAgeSeconds) !== "available";

    const cgPrices: Record<string, number> = {};
    if ((!marketPriceUsd || isStoredStale) && coingeckoId) {
      const idsToFetch = Array.from(
        new Set(["solana", coingeckoId, ...policy.approvedTokens.map((t) => t.coingeckoId)])
      );
      const spot = await getCoinGeckoClient().getSimplePrice(idsToFetch, false);
      if (spot.data) {
        for (const [k, v] of Object.entries(spot.data)) {
          if (typeof v?.usd === "number" && v.usd > 0) cgPrices[k] = v.usd;
        }
      }
      const entry = spot.data?.[coingeckoId];
      marketPriceUsd = typeof entry?.usd === "number" ? entry.usd : null;
      marketPriceObservedAt =
        typeof entry?.last_updated_at === "number" && entry.last_updated_at > 0
          ? new Date(entry.last_updated_at * 1000).toISOString()
          : spot.observedAt;
    } else if (coingeckoId && marketPriceUsd) {
      cgPrices[coingeckoId] = marketPriceUsd;
    }

    const [snapshot, dailySpentUsd] = await Promise.all([
      fetchTreasurySnapshot({
        multisigVaultAddress: overview.committee.treasuryAddress,
        restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
        stablecoinMint: overview.committee.baseStablecoinMint,
        knownTokens: policy.approvedTokens,
        usdPricesByCoingeckoId: cgPrices,
      }),
      getDailySpentUsd(overview.committee.id),
    ]);

    const existingTokenUsd =
      (snapshot.multisigVault.tokens.find((t) => t.mint === tokenAddress)?.usdValue ?? 0) +
      (snapshot.restrictedExecutionAccount.tokens.find((t) => t.mint === tokenAddress)?.usdValue ?? 0);

    const evaluation = evaluateTreasuryPolicy({
      amountUsd,
      network: parsed.data.network,
      tokenAddress,
      coingeckoId,
      routeId,
      policy,
      treasurySnapshot: snapshot,
      dailySpentUsd,
      riskAssessment: bundle?.riskAssessment ?? null,
      marketPriceUsd,
      marketPriceObservedAt,
      slippageBps: bundle?.treasurerProposal?.estimatedSlippageBps ?? null,
      liquidityUsd: null,
      existingTokenUsd,
      requireRiskAccept: Boolean(bundle),
    });

    return NextResponse.json({
      committeeId: overview.committee.id,
      policyVersion: policy.version,
      evaluation,
    });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Failed to evaluate treasury policy"
    );
  }
}
