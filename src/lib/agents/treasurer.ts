import {
  generateValidatedJsonWithRepair,
  type LlmTokenUsage,
  type StructuredModelInvoker,
} from "@/lib/agents/llm";
import {
  insertAgentReport,
  insertEvidenceSnapshots,
  upsertTreasurerProposal,
} from "@/lib/db/intelligence-repo";
import {
  DEFAULT_TREASURER_MAX_AGE_SECONDS,
  evaluateFreshness,
  type CoinGeckoClient,
} from "@/lib/market/coingecko";
import { TreasurerOutputSchema, type TreasurerOutput } from "@/lib/schemas/agents";
import type {
  AgentReport,
  EvidenceSnapshot,
  ProposalRecord,
  RiskAssessment,
  TreasurerProposalRecord,
  TreasuryPolicy,
  TreasurySnapshot,
} from "@/types/domain";

export interface TreasurerPrepResult {
  output: TreasurerOutput;
  report: AgentReport;
  treasurerProposal: TreasurerProposalRecord;
  spotEvidence: EvidenceSnapshot;
  modelId: string;
  provider: string;
  latencyMs: number;
  tokenUsage: LlmTokenUsage;
}

export async function runTreasurerAgent(params: {
  proposal: ProposalRecord;
  policy: TreasuryPolicy;
  riskAssessment: RiskAssessment;
  coingecko: CoinGeckoClient;
  treasurySnapshot: TreasurySnapshot;
  nowMs?: number;
  customInvoker?: StructuredModelInvoker;
}): Promise<TreasurerPrepResult> {
  if (params.riskAssessment.isBlocking || params.riskAssessment.decision !== "ACCEPT") {
    throw new Error(
      `Treasurer cannot prepare proposal ${params.proposal.id} while Risk decision is ${params.riskAssessment.decision}`
    );
  }

  const coingeckoId = params.proposal.coingeckoId;
  if (!coingeckoId) {
    throw new Error(`Proposal ${params.proposal.id} lacks coingeckoId for Treasurer spot verification`);
  }

  const nowMs = params.nowMs ?? Date.now();
  const spotRes = await params.coingecko.getSimplePrice([coingeckoId], true);
  const entry = spotRes.data?.[coingeckoId];
  const marketPriceUsd =
    typeof entry?.usd === "number" && entry.usd > 0 ? entry.usd : null;

  const effectiveObservedIso =
    typeof entry?.last_updated_at === "number" && entry.last_updated_at > 0
      ? new Date(entry.last_updated_at * 1000).toISOString()
      : spotRes.observedAt;

  const responseFreshness = evaluateFreshness(
    spotRes.observedAt,
    DEFAULT_TREASURER_MAX_AGE_SECONDS,
    nowMs
  );
  const upstreamFreshness = evaluateFreshness(
    effectiveObservedIso,
    DEFAULT_TREASURER_MAX_AGE_SECONDS,
    nowMs
  );

  const freshness =
    spotRes.status !== "available" || marketPriceUsd === null
      ? "unavailable"
      : responseFreshness === "stale" || upstreamFreshness === "stale"
        ? "stale"
        : "available";

  const spotEvidenceList = await insertEvidenceSnapshots([
    {
      proposalId: params.proposal.id,
      agentType: "treasurer",
      metricName: "treasurer_spot_reference_price_usd",
      metricValue: marketPriceUsd,
      metricUnit: "USD",
      dataStatus: freshness,
      source: "coingecko",
      endpointRef: "/api/v3/simple/price",
      rawPayload: {
        coingeckoId,
        lastUpdatedAt: entry?.last_updated_at ?? null,
        error: spotRes.error ?? null,
      },
      observedAt: effectiveObservedIso,
    },
  ]);

  const spotEvidence = spotEvidenceList[0]!;

  // Calculate policy-bounded allocation size without overriding deterministic reserve ceilings
  const availableStablecoin = params.treasurySnapshot.availableStablecoinBalance;
  const reserveHeadroom =
    availableStablecoin !== null
      ? Math.max(0, availableStablecoin - params.policy.minStablecoinReserveUsd)
      : null;

  const boundedAllocationUsd = Number(
    Math.min(
      params.proposal.proposedAmountUsd,
      params.policy.maxTradeSizeUsd,
      reserveHeadroom !== null ? reserveHeadroom : params.proposal.proposedAmountUsd
    ).toFixed(2)
  );

  const estimatedTokenQuantity =
    marketPriceUsd !== null && marketPriceUsd > 0 && boundedAllocationUsd > 0
      ? Number((boundedAllocationUsd / marketPriceUsd).toFixed(8))
      : null;

  const approvedRoute = params.policy.approvedRoutes.includes("devnet-test-escrow")
    ? "devnet-test-escrow"
    : params.policy.approvedRoutes[0] ?? null;
  const routeId = approvedRoute ?? "unapproved:no_policy_routes";
  const blockingReasons: string[] = [];
  if (!approvedRoute) {
    blockingReasons.push("Active treasury policy defines zero approved execution routes.");
  }
  if (freshness !== "available" || marketPriceUsd === null) {
    blockingReasons.push(
      `CoinGecko reference spot price is ${freshness} (must be <= ${DEFAULT_TREASURER_MAX_AGE_SECONDS}s old).`
    );
  }
  if (boundedAllocationUsd <= 0) {
    blockingReasons.push("Computed allocation is <= $0 after policy reserve headroom checks.");
  }

  // Milestone 2 intentionally does NOT query Mainnet Jupiter or execute Devnet swaps.
  // Any unavailable swap quote is explicitly recorded as 'unavailable'.
  const deterministicTreasurerOutput: TreasurerOutput = {
    recommendation: blockingReasons.length > 0 ? "block" : "ready_to_execute",
    confidence: blockingReasons.length > 0 ? 0.35 : 0.82,
    proposedAllocationUsd: Math.max(0.01, boundedAllocationUsd),
    estimatedTradeSizeUsd: Math.max(0.01, boundedAllocationUsd),
    estimatedTokenQuantity,
    marketReferencePriceUsd: marketPriceUsd,
    marketPriceObservedAt: marketPriceUsd !== null ? effectiveObservedIso : null,
    swapQuoteStatus: "unavailable",
    quoteSource: "coingecko_spot_only (swap_quote_unavailable_in_m2)",
    routeId,
    expectedSlippageBps: null,
    slippageWithinPolicy: null,
    executionAssumptions: [
      `Milestone 2 preparation only: no Solana transaction built, signed, or executed.`,
      `Estimated token size uses CoinGecko spot reference ($${
        marketPriceUsd ?? "unavailable"
      }) minus zero fabricated DEX pool slippage.`,
      `On-chain Devnet swap quote marked unavailable until Milestone 4 ExecutionRouteProvider integration.`,
    ],
    checksSummary: [
      `Spot price status: ${freshness} (observedAt ${effectiveObservedIso})`,
      `Policy trade cap check: $${boundedAllocationUsd.toFixed(2)} <= maxTradeSizeUsd $${params.policy.maxTradeSizeUsd.toFixed(2)}`,
      `Swap quote availability: unavailable (explicitly recorded, never fabricated)`,
      `Execution guard: Milestone 2 non-executing preparation mode`,
    ],
    blockingReason: blockingReasons.length > 0 ? blockingReasons.join(" ") : null,
    executionStatusNote: "PREPARATION_ONLY_NO_M2_EXECUTION",
  };

  const generated = await generateValidatedJsonWithRepair<TreasurerOutput>({
    request: {
      role: "treasurer",
      systemPrompt:
        "You are Treasurer preparing a NON-EXECUTING structured trade proposal for Milestone 2. Do NOT execute or sign transactions. Never fabricate swap quotes: keep swapQuoteStatus='unavailable' and expectedSlippageBps=null when no live Devnet DEX quote exists. Return ONLY valid JSON matching TreasurerOutputSchema.",
      userPrompt: JSON.stringify({
        proposal: {
          id: params.proposal.id,
          symbol: params.proposal.tokenSymbol,
          proposedAmountUsd: params.proposal.proposedAmountUsd,
        },
        policyLimits: {
          maxTradeSizeUsd: params.policy.maxTradeSizeUsd,
          maxSlippageBps: params.policy.maxSlippageBps,
          approvedRoutes: params.policy.approvedRoutes,
        },
        spotReference: {
          marketPriceUsd,
          freshness,
          observedAt: spotRes.observedAt,
        },
        suggestedPreparation: deterministicTreasurerOutput,
      }),
      schema: TreasurerOutputSchema,
    },
    deterministicBuilder: () => deterministicTreasurerOutput,
    customInvoker: params.customInvoker,
  });

  // Deterministic invariant enforcement: Treasurer cannot claim available quotes, unapproved routes, or M2 execution
  const finalOutput: TreasurerOutput = {
    ...generated.data,
    proposedAllocationUsd: deterministicTreasurerOutput.proposedAllocationUsd,
    estimatedTradeSizeUsd: deterministicTreasurerOutput.estimatedTradeSizeUsd,
    estimatedTokenQuantity: deterministicTreasurerOutput.estimatedTokenQuantity,
    marketReferencePriceUsd: deterministicTreasurerOutput.marketReferencePriceUsd,
    marketPriceObservedAt: deterministicTreasurerOutput.marketPriceObservedAt,
    quoteSource: deterministicTreasurerOutput.quoteSource,
    routeId: params.policy.approvedRoutes.includes(generated.data.routeId)
      ? generated.data.routeId
      : deterministicTreasurerOutput.routeId,
    swapQuoteStatus: "unavailable",
    expectedSlippageBps: null,
    slippageWithinPolicy: null,
    recommendation:
      blockingReasons.length > 0 ? "block" : generated.data.recommendation,
    blockingReason:
      blockingReasons.length > 0
        ? blockingReasons.join(" ")
        : generated.data.blockingReason,
    executionStatusNote: "PREPARATION_ONLY_NO_M2_EXECUTION",
  };

  const report = await insertAgentReport({
    proposalId: params.proposal.id,
    agentType: "treasurer",
    modelId: generated.modelId,
    recommendation: finalOutput.recommendation,
    confidence: finalOutput.confidence,
    summary: `Prepared $${finalOutput.proposedAllocationUsd.toFixed(
      2
    )} non-executing allocation via route ${finalOutput.routeId}; swap quote status=${finalOutput.swapQuoteStatus}.`,
    reasoning: finalOutput as unknown as Record<string, unknown>,
    evidenceIds: [spotEvidence.id],
  });

  const treasurerProposal = await upsertTreasurerProposal({
    proposalId: params.proposal.id,
    committeeId: params.proposal.committeeId,
    agentReportId: report.id,
    proposedAllocationUsd: finalOutput.proposedAllocationUsd,
    estimatedTradeSizeUsd: finalOutput.estimatedTradeSizeUsd,
    estimatedTokenQuantity: finalOutput.estimatedTokenQuantity,
    marketPriceUsd: finalOutput.marketReferencePriceUsd,
    marketPriceObservedAt: finalOutput.marketPriceObservedAt,
    swapQuoteStatus: finalOutput.swapQuoteStatus,
    quoteSource: finalOutput.quoteSource,
    routeId: finalOutput.routeId,
    estimatedSlippageBps: finalOutput.expectedSlippageBps,
    executionAssumptions: finalOutput.executionAssumptions,
    validationChecks: finalOutput.checksSummary,
    isBlocked: finalOutput.recommendation === "block",
    blockingReason: finalOutput.blockingReason,
  });

  return {
    output: finalOutput,
    report,
    treasurerProposal,
    spotEvidence,
    modelId: generated.modelId,
    provider: generated.provider,
    latencyMs: generated.latencyMs,
    tokenUsage: generated.tokenUsage,
  };
}
