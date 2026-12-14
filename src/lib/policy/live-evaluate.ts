import type { z } from "zod";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getDailySpentUsd } from "@/lib/db/governance-repo";
import { getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";
import { evaluateFreshness, getCoinGeckoClient } from "@/lib/market/coingecko";
import { evaluateTreasuryPolicy } from "@/lib/policy/engine";
import type { EvaluatePolicyBodySchema } from "@/lib/schemas/request-schemas";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";

export class PolicyRequestError extends Error {
  constructor(
    public readonly status: 400 | 404,
    public readonly code: "ERR_VALIDATION" | "ERR_NOT_FOUND",
    message: string
  ) {
    super(message);
  }
}

/** Runs the deterministic policy engine against the live treasury, today's spend and CoinGecko prices. */
export async function evaluateLivePolicy(input: z.infer<typeof EvaluatePolicyBodySchema>) {
  const overview = await getCommitteeOverview();
  const policy = overview.activePolicy;
  const bundle = input.proposalId ? await getCommitteeProposalBundle(input.proposalId) : null;

  if (input.proposalId && !bundle) {
    throw new PolicyRequestError(404, "ERR_NOT_FOUND", `Proposal ${input.proposalId} not found.`);
  }

  const amountUsd =
    input.amountUsd ?? bundle?.treasurerProposal?.proposedAllocationUsd ?? bundle?.proposal.proposedAmountUsd;
  const tokenAddress = input.tokenAddress ?? bundle?.proposal.tokenAddress;
  const coingeckoId = input.coingeckoId ?? bundle?.proposal.coingeckoId ?? null;
  const routeId = input.routeId ?? bundle?.treasurerProposal?.routeId ?? policy.approvedRoutes[0] ?? "";

  if (!amountUsd || !tokenAddress) {
    throw new PolicyRequestError(400, "ERR_VALIDATION", "Supply proposalId or explicit amountUsd and tokenAddress.");
  }

  let marketPriceUsd = bundle?.treasurerProposal?.marketPriceUsd ?? null;
  let marketPriceObservedAt = bundle?.treasurerProposal?.marketPriceObservedAt ?? null;
  const isStoredStale =
    !marketPriceObservedAt || evaluateFreshness(marketPriceObservedAt, policy.maxPriceAgeSeconds) !== "available";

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
    network: input.network,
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

  return { overview, committeeId: overview.committee.id, policyVersion: policy.version, evaluation };
}
