import {
  generateValidatedJsonWithRepair,
  type LlmTokenUsage,
  type StructuredModelInvoker,
} from "@/lib/agents/llm";
import { insertEvidenceSnapshots, insertOpportunities } from "@/lib/db/intelligence-repo";
import { appendAuditEvent } from "@/lib/db/audit";
import type { CoinGeckoClient } from "@/lib/market/coingecko";
import {
  ScoutOutputSchema,
  type ScoutCandidate,
  type ScoutOutput,
} from "@/lib/schemas/agents";
import type { Opportunity, TreasuryPolicy } from "@/types/domain";

export interface ScoutScanResult {
  ok: boolean;
  opportunities: Opportunity[];
  candidates: ScoutCandidate[];
  modelId: string;
  provider?: string;
  latencyMs?: number;
  tokenUsage?: LlmTokenUsage;
  fetchedAt: string;
  endpointRefs: string[];
  error?: {
    code: string;
    message: string;
  };
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Number(value.toFixed(2))));
}

function buildScoutCandidateFromMarket(params: {
  id: string;
  symbol: string;
  name: string;
  tokenAddress: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  isTrending: boolean;
  isPolicyApproved: boolean;
  observedAt: string;
  endpointRef: string;
  policy: TreasuryPolicy;
  liquidityUsd?: number | null;
  poolName?: string | null;
}): ScoutCandidate {
  const isLongTail = Boolean(params.poolName);
  const turnover =
    params.marketCapUsd && params.marketCapUsd > 0 && params.volume24hUsd !== null
      ? params.volume24hUsd / params.marketCapUsd
      : 0;

  let score = 40;
  if (params.isTrending) score += 18;
  if (isLongTail) {
    score += 20;
    const liq = params.liquidityUsd ?? 0;
    if (liq >= 250_000) score += 8;
    else if (liq < 25_000) score -= 15;
  }
  if (params.isPolicyApproved) score += 15;
  if (params.priceChange24hPct !== null) {
    score += Math.max(-15, Math.min(20, params.priceChange24hPct * 1.1));
  }
  if (turnover > 0.08) score += 12;
  else if (turnover > 0.03) score += 6;
  if (params.priceUsd === null || params.volume24hUsd === null) score -= 12;

  const signalType = isLongTail
    ? "LONG_TAIL_DEX_TRENDING"
    : params.isTrending
    ? "TRENDING_MOMENTUM"
    : turnover >= 0.08
      ? "HIGH_VOLUME_TURNOVER"
      : params.isPolicyApproved
        ? "POLICY_APPROVED_ASSET"
        : "SOLANA_ECOSYSTEM_LISTING";

  const changeStr =
    params.priceChange24hPct !== null
      ? `${params.priceChange24hPct >= 0 ? "+" : ""}${params.priceChange24hPct.toFixed(2)}% 24h move`
      : "24h price change unavailable";
  const volStr =
    params.volume24hUsd !== null
      ? `$${Math.round(params.volume24hUsd).toLocaleString("en-US")} 24h volume`
      : "24h volume unavailable";

  const suggestedCap = Math.min(
    params.policy.smallAutoLimitUsd > 0 ? params.policy.smallAutoLimitUsd : 25,
    params.policy.maxTradeSizeUsd
  );
  const suggestedAmountUsd = Number(Math.max(0.01, Math.min(25, suggestedCap)).toFixed(2));

  return {
    coingeckoId: params.id,
    tokenAddress: params.tokenAddress,
    tokenSymbol: params.symbol.toUpperCase(),
    tokenName: params.name,
    network: "devnet",
    signalType,
    suggestedAmountUsd,
    marketMetrics: {
      priceUsd: params.priceUsd,
      marketCapUsd: params.marketCapUsd,
      volume24hUsd: params.volume24hUsd,
      priceChange24hPct: params.priceChange24hPct,
      liquidityUsd: params.liquidityUsd ?? null,
    },
    discoveryReason: isLongTail
      ? `Scout found ${params.name} (${params.symbol.toUpperCase()}) trending on Solana DEXes in the ${params.poolName} pool via CoinGecko on-chain data (${changeStr}; ${volStr}; ${
          params.liquidityUsd != null
            ? `$${Math.round(params.liquidityUsd).toLocaleString("en-US")} pool liquidity`
            : "pool liquidity unavailable"
        }). Long-tail token: Analyst and Risk must check holders and authorities before any trade.`.slice(0, 600)
      : `Scout surfaced ${params.name} (${params.symbol.toUpperCase()}) via CoinGecko ${
          params.isTrending ? "trending & " : ""
        }Solana market listing (${changeStr}; ${volStr}; DEX liquidity pending Analyst check).`,
    initialOpportunityScore: clampScore(score),
    dataSource: "coingecko",
    endpointRef: params.endpointRef,
    observedAt: params.observedAt,
    dataStatus: params.priceUsd === null ? "unavailable" : "available",
  };
}

export async function runScoutDiscovery(params: {
  committeeId: string;
  policy: TreasuryPolicy;
  coingecko: CoinGeckoClient;
  maxCandidates?: number;
  forceRefresh?: boolean;
  customInvoker?: StructuredModelInvoker;
  /** "long_tail" adds trending Solana DEX tokens; "allowlist" keeps Scout to policy-approved tokens (autonomous mandate). */
  scope?: "long_tail" | "allowlist";
}): Promise<ScoutScanResult> {
  const scope = params.scope ?? "long_tail";
  const maxCandidates = Math.min(5, Math.max(1, params.maxCandidates ?? 3));
  const approvedIds = params.policy.approvedTokens
    .map((t) => t.coingeckoId)
    .filter((id) => id && id !== "usd-coin");
  const mintByCoingeckoId = new Map(
    params.policy.approvedTokens.map((t) => [t.coingeckoId, t.mint])
  );

  const [trendingRes, solMarketsRes, approvedMarketsRes, poolsRes] = await Promise.all([
    params.coingecko.getTrending(params.forceRefresh),
    params.coingecko.getMarkets({
      category: "solana-ecosystem",
      perPage: 12,
      forceRefresh: params.forceRefresh,
    }),
    approvedIds.length > 0
      ? params.coingecko.getMarkets({
          ids: approvedIds,
          perPage: approvedIds.length,
          forceRefresh: params.forceRefresh,
        })
      : Promise.resolve(null),
    scope === "long_tail"
      ? params.coingecko.getOnchainTrendingPools(params.forceRefresh)
      : Promise.resolve(null),
  ]);

  const endpointRefs: string[] = [];
  if (trendingRes.status === "available") endpointRefs.push(trendingRes.endpointRef);
  if (solMarketsRes.status === "available") endpointRefs.push(solMarketsRes.endpointRef);
  if (approvedMarketsRes && approvedMarketsRes.status === "available") {
    endpointRefs.push(approvedMarketsRes.endpointRef);
  }

  if (poolsRes && poolsRes.status === "available") endpointRefs.push(poolsRes.endpointRef);

  const trendingIds = new Set((trendingRes.data ?? []).map((t) => t.id));
  const rawPool = new Map<
    string,
    {
      id: string;
      symbol: string;
      name: string;
      priceUsd: number | null;
      marketCapUsd: number | null;
      volume24hUsd: number | null;
      priceChange24hPct: number | null;
      observedAt: string;
      endpointRef: string;
      tokenAddress?: string;
      liquidityUsd?: number | null;
      poolName?: string;
    }
  >();

  for (const row of [
    ...(approvedMarketsRes?.data ?? []),
    ...(solMarketsRes.data ?? []),
  ]) {
    if (row.id === "usd-coin" || row.id === "tether") continue;
    rawPool.set(row.id, {
      id: row.id,
      symbol: row.symbol,
      name: row.name,
      priceUsd: row.current_price,
      marketCapUsd: row.market_cap,
      volume24hUsd: row.total_volume,
      priceChange24hPct: row.price_change_percentage_24h,
      observedAt:
        approvedMarketsRes?.data?.some((a) => a.id === row.id)
          ? approvedMarketsRes.observedAt
          : solMarketsRes.observedAt,
      endpointRef: "/api/v3/coins/markets",
    });
  }

  for (const t of trendingRes.data ?? []) {
    if (t.id === "usd-coin" || t.id === "tether") continue;
    if (!rawPool.has(t.id)) {
      rawPool.set(t.id, {
        id: t.id,
        symbol: t.symbol,
        name: t.name,
        priceUsd: t.priceUsd,
        marketCapUsd: null,
        volume24hUsd: null,
        priceChange24hPct: null,
        observedAt: trendingRes.observedAt,
        endpointRef: "/api/v3/search/trending",
      });
    }
  }

  const STABLE_OR_MAJOR = new Set(["usd-coin", "tether", "solana", "wrapped-solana", "bitcoin", "ethereum"]);
  for (const pool of poolsRes?.data ?? []) {
    // Analyst needs a CoinGecko coin page for central-market evidence; skip unlisted tokens.
    if (!pool.coingeckoId || STABLE_OR_MAJOR.has(pool.coingeckoId)) continue;
    if (rawPool.has(pool.coingeckoId)) continue;
    rawPool.set(pool.coingeckoId, {
      id: pool.coingeckoId,
      symbol: pool.symbol,
      name: pool.name,
      priceUsd: pool.priceUsd,
      marketCapUsd: pool.marketCapUsd ?? pool.fdvUsd,
      volume24hUsd: pool.volume24hUsd,
      priceChange24hPct: pool.priceChange24hPct,
      observedAt: poolsRes!.observedAt,
      endpointRef: "/api/v3/onchain/networks/solana/trending_pools",
      tokenAddress: pool.mint,
      liquidityUsd: pool.liquidityUsd,
      poolName: pool.poolName,
    });
  }

  if (scope === "allowlist") {
    for (const id of Array.from(rawPool.keys())) {
      if (!approvedIds.includes(id)) rawPool.delete(id);
    }
  }

  if (rawPool.size === 0) {
    const upstreamErr =
      solMarketsRes.error ?? trendingRes.error ?? approvedMarketsRes?.error;
    await appendAuditEvent({
      committeeId: params.committeeId,
      eventType: "SCOUT_SCAN_UNAVAILABLE",
      actor: "scout",
      eventData: {
        errorCode: upstreamErr?.code ?? "UPSTREAM_UNAVAILABLE",
        message: upstreamErr?.message ?? "No CoinGecko market listings returned",
      },
    });
    return {
      ok: false,
      opportunities: [],
      candidates: [],
      modelId: "deterministic:scout-v1",
      fetchedAt: new Date().toISOString(),
      endpointRefs,
      error: {
        code: upstreamErr?.code ?? "ERR_UPSTREAM_DATA",
        message: upstreamErr?.message ?? "Unable to fetch market listings from CoinGecko",
      },
    };
  }

  const deterministicCandidates = Array.from(rawPool.values())
    .map((entry) =>
      buildScoutCandidateFromMarket({
        ...entry,
        tokenAddress: mintByCoingeckoId.get(entry.id) ?? entry.tokenAddress ?? null,
        isTrending: trendingIds.has(entry.id),
        isPolicyApproved: approvedIds.includes(entry.id),
        policy: params.policy,
      })
    )
    .sort((a, b) => b.initialOpportunityScore - a.initialOpportunityScore)
    .slice(0, maxCandidates);

  const generated = await generateValidatedJsonWithRepair<ScoutOutput>({
    request: {
      role: "scout",
      systemPrompt:
        "You are Scout, an investment discovery agent for a Solana Devnet treasury committee. Identify and score opportunities ONLY from the supplied CoinGecko market payloads. Never invent prices, volumes, market caps, liquidity, or token addresses. Set missing metrics to null. Never authorize or execute trades. Return ONLY valid JSON matching ScoutOutputSchema.",
      userPrompt: JSON.stringify({
        task: "Rank top candidates and summarize why each opportunity was discovered.",
        maxCandidates,
        candidatesInput: deterministicCandidates,
      }),
      schema: ScoutOutputSchema,
    },
    deterministicBuilder: () => ({ candidates: deterministicCandidates }),
    customInvoker: params.customInvoker,
  });

  const candidateById = new Map(deterministicCandidates.map((c) => [c.coingeckoId, c]));
  const seenIds = new Set<string>();

  // Pin every factual market field, mint, source, and observedAt timestamp from CoinGecko input
  const validatedCandidates: ScoutCandidate[] = [];
  for (const llmCand of generated.data.candidates) {
    const base = candidateById.get(llmCand.coingeckoId);
    if (!base) {
      throw new Error(
        `Scout LLM referenced unknown CoinGecko ID "${llmCand.coingeckoId}" not in retrieved market feed`
      );
    }
    if (seenIds.has(llmCand.coingeckoId)) {
      continue;
    }
    seenIds.add(llmCand.coingeckoId);
    validatedCandidates.push({
      ...base,
      discoveryReason: llmCand.discoveryReason,
      initialOpportunityScore: llmCand.initialOpportunityScore,
      signalType: llmCand.signalType,
      suggestedAmountUsd: Math.min(llmCand.suggestedAmountUsd, params.policy.maxTradeSizeUsd),
    });
    if (validatedCandidates.length >= maxCandidates) break;
  }

  const fetchedAt = validatedCandidates[0]?.observedAt ?? new Date().toISOString();

  const opportunities = await insertOpportunities(
    validatedCandidates.map((cand) => ({
      committeeId: params.committeeId,
      coingeckoId: cand.coingeckoId,
      tokenAddress: cand.tokenAddress,
      tokenSymbol: cand.tokenSymbol,
      tokenName: cand.tokenName,
      signalType: cand.signalType,
      discoveryScore: cand.initialOpportunityScore,
      discoveryReason: cand.discoveryReason,
      suggestedAmountUsd: cand.suggestedAmountUsd,
      marketSnapshot: cand.marketMetrics,
      dataStatus: cand.dataStatus,
      source: cand.dataSource,
      endpointRef: cand.endpointRef,
      observedAt: cand.observedAt,
    }))
  );

  // Persist evidence snapshots attached to each discovered opportunity
  const evidenceInputs = opportunities.flatMap((opp, idx) => {
    const cand = validatedCandidates[idx];
    if (!cand) return [];
    return [
      {
        opportunityId: opp.id,
        agentType: "scout" as const,
        metricName: "spot_price_usd",
        metricValue: cand.marketMetrics.priceUsd,
        metricUnit: "USD",
        dataStatus: cand.marketMetrics.priceUsd === null ? ("unavailable" as const) : ("available" as const),
        source: cand.dataSource,
        endpointRef: cand.endpointRef,
        rawPayload: cand.marketMetrics as unknown as Record<string, unknown>,
        observedAt: cand.observedAt,
      },
      {
        opportunityId: opp.id,
        agentType: "scout" as const,
        metricName: "volume_24h_usd",
        metricValue: cand.marketMetrics.volume24hUsd,
        metricUnit: "USD",
        dataStatus: cand.marketMetrics.volume24hUsd === null ? ("unavailable" as const) : ("available" as const),
        source: cand.dataSource,
        endpointRef: cand.endpointRef,
        rawPayload: cand.marketMetrics as unknown as Record<string, unknown>,
        observedAt: cand.observedAt,
      },
    ];
  });

  await insertEvidenceSnapshots(evidenceInputs);

  await appendAuditEvent({
    committeeId: params.committeeId,
    eventType: "SCOUT_SCAN_COMPLETED",
    actor: "scout",
    eventData: {
      modelId: generated.modelId,
      provider: generated.provider,
      latencyMs: generated.latencyMs,
      tokenUsage: generated.tokenUsage,
      opportunityCount: opportunities.length,
      coingeckoIds: opportunities.map((o) => o.coingeckoId),
      endpointRefs,
    },
  });

  return {
    ok: true,
    opportunities,
    candidates: validatedCandidates,
    modelId: generated.modelId,
    provider: generated.provider,
    latencyMs: generated.latencyMs,
    tokenUsage: generated.tokenUsage,
    fetchedAt,
    endpointRefs,
  };
}
