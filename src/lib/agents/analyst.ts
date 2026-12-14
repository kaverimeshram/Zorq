import { PublicKey, type Connection } from "@solana/web3.js";
import {
  generateValidatedJsonWithRepair,
  type LlmTokenUsage,
  type StructuredModelInvoker,
} from "@/lib/agents/llm";
import { insertAgentReport, insertEvidenceSnapshots } from "@/lib/db/intelligence-repo";
import type { CoinGeckoClient } from "@/lib/market/coingecko";
import { describeSecuritySignals, summarizeOnchainToken } from "@/lib/market/onchain";
import { inspectSolanaTokenOnDevnet } from "@/lib/market/solana-token";
import {
  AnalystOutputSchema,
  verifyCitedClaimsAgainstEvidence,
  type AnalystOutput,
  type CitedClaim,
} from "@/lib/schemas/agents";
import type { AgentReport, EvidenceSnapshot, ProposalRecord } from "@/types/domain";

export interface AnalystExecutionResult {
  output: AnalystOutput;
  report: AgentReport;
  evidenceSnapshots: EvidenceSnapshot[];
  modelId: string;
  provider: string;
  latencyMs: number;
  tokenUsage: LlmTokenUsage;
  discoveredSolanaMint: string | null;
}

function computeHistoricalMetrics(prices: Array<[number, number]>, volumes: Array<[number, number]>) {
  if (prices.length < 2) {
    return {
      periodReturnPct: null,
      dailyVolatilityPct: null,
      maxDrawdownPct: null,
      recentVolumeRatio: null,
    };
  }

  const firstPrice = prices[0]![1];
  const lastPrice = prices[prices.length - 1]![1];
  const periodReturnPct =
    firstPrice > 0 ? Number((((lastPrice - firstPrice) / firstPrice) * 100).toFixed(2)) : null;

  const returns: number[] = [];
  let peak = prices[0]![1];
  let maxDrawdown = 0;

  for (let i = 0; i < prices.length; i++) {
    const p = prices[i]![1];
    if (p > peak) peak = p;
    if (peak > 0) {
      const dd = ((peak - p) / peak) * 100;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }
    if (i > 0) {
      const prev = prices[i - 1]![1];
      if (prev > 0) {
        returns.push(((p - prev) / prev) * 100);
      }
    }
  }

  let dailyVolatilityPct: number | null = null;
  if (returns.length >= 2) {
    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const variance =
      returns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (returns.length - 1);
    dailyVolatilityPct = Number(Math.sqrt(variance).toFixed(2));
  }

  let recentVolumeRatio: number | null = null;
  if (volumes.length >= 10) {
    const splitIdx = Math.max(1, volumes.length - Math.min(7, Math.floor(volumes.length / 3)));
    const baselineSlice = volumes.slice(0, splitIdx).map((v) => v[1]);
    const recentSlice = volumes.slice(splitIdx).map((v) => v[1]);
    const baselineAvg =
      baselineSlice.reduce((a, b) => a + b, 0) / Math.max(1, baselineSlice.length);
    const recentAvg = recentSlice.reduce((a, b) => a + b, 0) / Math.max(1, recentSlice.length);
    if (baselineAvg > 0) {
      recentVolumeRatio = Number((recentAvg / baselineAvg).toFixed(2));
    }
  }

  return {
    periodReturnPct,
    dailyVolatilityPct,
    maxDrawdownPct: Number(maxDrawdown.toFixed(2)),
    recentVolumeRatio,
  };
}

function claimFromSnapshot(snap: EvidenceSnapshot, claimText: string): CitedClaim {
  return {
    claim: claimText,
    evidenceSnapshotId: snap.id,
    value: snap.metricValue,
    unit: snap.metricUnit,
    source: snap.source,
    endpointRef: snap.endpointRef,
    observedAt: snap.observedAt,
    dataStatus: snap.dataStatus,
  };
}

export async function runAnalystAgent(params: {
  proposal: ProposalRecord;
  coingecko: CoinGeckoClient;
  connection?: Connection;
  forceRefresh?: boolean;
  customInvoker?: StructuredModelInvoker;
}): Promise<AnalystExecutionResult> {
  const coingeckoId = params.proposal.coingeckoId;
  if (!coingeckoId) {
    throw new Error(`Proposal ${params.proposal.id} has no coingeckoId for Analyst research`);
  }

  const [detailRes, chartRes] = await Promise.all([
    params.coingecko.getCoinDetail(coingeckoId, params.forceRefresh),
    params.coingecko.getMarketChart(coingeckoId, 30, params.forceRefresh),
  ]);

  const rawDiscoveredMint =
    detailRes.status === "available" && detailRes.data?.platforms?.solana
      ? detailRes.data.platforms.solana.trim() || null
      : null;

  let discoveredMint: string | null = null;
  if (rawDiscoveredMint) {
    try {
      const pk = new PublicKey(rawDiscoveredMint);
      if (pk.toBase58() !== "11111111111111111111111111111111") {
        discoveredMint = pk.toBase58();
      }
    } catch {
      discoveredMint = null;
    }
  }

  const effectiveMint =
    !params.proposal.tokenAddress.startsWith("unavailable:")
      ? params.proposal.tokenAddress
      : discoveredMint;

  const [solanaInspection, onchainDataRes, onchainInfoRes] = effectiveMint
    ? await Promise.all([
        inspectSolanaTokenOnDevnet({
          mintAddress: effectiveMint,
          connection: params.connection,
        }),
        params.coingecko.getOnchainTokenData(effectiveMint, params.forceRefresh),
        params.coingecko.getOnchainTokenInfo(effectiveMint, params.forceRefresh),
      ])
    : [null, null, null];
  const onchainInfoAvailable = onchainInfoRes?.status === "available";
  const onchain = summarizeOnchainToken(
    onchainDataRes?.status === "available" ? onchainDataRes.data : null,
    onchainInfoAvailable ? onchainInfoRes.data : null
  );
  const noMintError = { message: "No verified Solana mint address available for CoinGecko onchain lookup." };

  const marketData = detailRes.data?.market_data;
  const spotPriceUsd = marketData?.current_price?.usd ?? null;
  const marketCapUsd = marketData?.market_cap?.usd ?? null;
  const volume24hUsd = marketData?.total_volume?.usd ?? null;
  const change24hPct = marketData?.price_change_percentage_24h ?? null;
  const change7dPct = marketData?.price_change_percentage_7d ?? null;

  const usableTickers = (detailRes.data?.tickers ?? []).filter(
    (t) =>
      !t.is_anomaly &&
      !t.is_stale &&
      typeof t.bid_ask_spread_percentage === "number" &&
      t.bid_ask_spread_percentage >= 0 &&
      typeof t.converted_volume?.usd === "number"
  );

  const avgSpreadBps =
    usableTickers.length > 0
      ? Math.round(
          (usableTickers.reduce((sum, t) => sum + (t.bid_ask_spread_percentage ?? 0), 0) /
            usableTickers.length) *
            100
        )
      : null;

  const tickerDepthProxyUsd =
    usableTickers.length > 0
      ? Number(
          usableTickers
            .slice(0, 5)
            .reduce((sum, t) => sum + (t.converted_volume?.usd ?? 0), 0)
            .toFixed(2)
        )
      : null;

  const hist = chartRes.data
    ? computeHistoricalMetrics(chartRes.data.prices, chartRes.data.total_volumes)
    : {
        periodReturnPct: null,
        dailyVolatilityPct: null,
        maxDrawdownPct: null,
        recentVolumeRatio: null,
      };

  const detailEndpoint = `/api/v3/coins/${encodeURIComponent(coingeckoId)}`;
  const chartEndpoint = `/api/v3/coins/${encodeURIComponent(coingeckoId)}/market_chart`;

  const evidenceSnapshots = await insertEvidenceSnapshots([
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "spot_price_usd",
      metricValue: spotPriceUsd,
      metricUnit: "USD",
      dataStatus: spotPriceUsd !== null ? "available" : "unavailable",
      source: "coingecko",
      endpointRef: detailEndpoint,
      rawPayload: {
        change24hPct,
        change7dPct,
        error: detailRes.error ?? null,
      },
      observedAt: detailRes.observedAt,
    },
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "market_cap_usd",
      metricValue: marketCapUsd,
      metricUnit: "USD",
      dataStatus: marketCapUsd !== null ? "available" : "unavailable",
      source: "coingecko",
      endpointRef: detailEndpoint,
      rawPayload: { circulatingSupply: marketData?.circulating_supply ?? null },
      observedAt: detailRes.observedAt,
    },
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "volume_24h_usd",
      metricValue: volume24hUsd,
      metricUnit: "USD",
      dataStatus: volume24hUsd !== null ? "available" : "unavailable",
      source: "coingecko",
      endpointRef: detailEndpoint,
      rawPayload: { recentVolumeRatio: hist.recentVolumeRatio },
      observedAt: detailRes.observedAt,
    },
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "avg_ticker_spread_bps",
      metricValue: avgSpreadBps,
      metricUnit: "bps",
      dataStatus: avgSpreadBps !== null ? "available" : "unavailable",
      source: "coingecko",
      endpointRef: detailEndpoint,
      rawPayload: { usableTickerCount: usableTickers.length, tickerDepthProxyUsd },
      observedAt: detailRes.observedAt,
    },
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "historical_30d_max_drawdown_pct",
      metricValue: hist.maxDrawdownPct,
      metricUnit: "pct",
      dataStatus: hist.maxDrawdownPct !== null ? "available" : "unavailable",
      source: "coingecko",
      endpointRef: chartEndpoint,
      rawPayload: {
        periodReturnPct: hist.periodReturnPct,
        dailyVolatilityPct: hist.dailyVolatilityPct,
        pointCount: chartRes.data?.prices.length ?? 0,
        error: chartRes.error ?? null,
      },
      observedAt: chartRes.observedAt,
    },
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "devnet_top5_holder_concentration_pct",
      metricValue: solanaInspection?.top5HolderConcentrationPct ?? null,
      metricUnit: "pct",
      dataStatus: solanaInspection?.dataStatus ?? "unavailable",
      source: "solana_devnet_rpc",
      endpointRef: solanaInspection?.endpointRef ?? "getParsedAccountInfo + getTokenLargestAccounts",
      rawPayload: {
        mintAddress: effectiveMint ?? null,
        mintExistsOnDevnet: solanaInspection?.mintExistsOnDevnet ?? false,
        unavailableReason:
          solanaInspection?.unavailableReason ??
          "No verified Solana mint address available to inspect Devnet holder distribution.",
      },
      observedAt: solanaInspection?.observedAt ?? new Date().toISOString(),
    },
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "onchain_liquidity_usd",
      metricValue: onchain.liquidityUsd,
      metricUnit: "USD",
      dataStatus: onchain.liquidityUsd !== null ? "available" : "unavailable",
      source: "coingecko",
      endpointRef: onchainDataRes?.endpointRef ?? "/api/v3/onchain/networks/solana/tokens/{address}",
      rawPayload: {
        mintAddress: effectiveMint ?? null,
        priceUsd: onchain.priceUsd,
        volume24hUsd: onchain.volume24hUsd,
        fdvUsd: onchain.fdvUsd,
        topPools: onchain.topPools,
        error: effectiveMint ? (onchainDataRes?.error ?? null) : noMintError,
      },
      observedAt: onchainDataRes?.observedAt ?? new Date().toISOString(),
    },
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "onchain_top10_holder_pct",
      metricValue: onchain.top10HolderPct,
      metricUnit: "pct",
      dataStatus: onchain.top10HolderPct !== null ? "available" : "unavailable",
      source: "coingecko",
      endpointRef: onchainInfoRes?.endpointRef ?? "/api/v3/onchain/networks/solana/tokens/{address}/info",
      rawPayload: {
        mintAddress: effectiveMint ?? null,
        holderCount: onchain.holderCount,
        distribution: onchain.holderDistribution,
        error: effectiveMint ? (onchainInfoRes?.error ?? null) : noMintError,
      },
      observedAt: onchainInfoRes?.observedAt ?? new Date().toISOString(),
    },
    {
      proposalId: params.proposal.id,
      agentType: "analyst",
      metricName: "onchain_token_security",
      metricValue: onchain.gtScore,
      metricUnit: "gt_score",
      dataStatus: onchainInfoAvailable ? "available" : "unavailable",
      source: "coingecko",
      endpointRef: onchainInfoRes?.endpointRef ?? "/api/v3/onchain/networks/solana/tokens/{address}/info",
      rawPayload: {
        mintAddress: effectiveMint ?? null,
        mintAuthority: onchain.mintAuthority,
        freezeAuthority: onchain.freezeAuthority,
        isHoneypot: onchain.isHoneypot,
        gtVerified: onchain.gtVerified,
        developerHoldingPct: onchain.developerHoldingPct,
        error: effectiveMint ? (onchainInfoRes?.error ?? null) : noMintError,
      },
      observedAt: onchainInfoRes?.observedAt ?? new Date().toISOString(),
    },
  ]);

  const byMetric = new Map(evidenceSnapshots.map((s) => [s.metricName, s]));
  const priceSnap = byMetric.get("spot_price_usd")!;
  const mcapSnap = byMetric.get("market_cap_usd")!;
  const volSnap = byMetric.get("volume_24h_usd")!;
  const spreadSnap = byMetric.get("avg_ticker_spread_bps")!;
  const ddSnap = byMetric.get("historical_30d_max_drawdown_pct")!;
  const holderSnap = byMetric.get("devnet_top5_holder_concentration_pct")!;
  const liquiditySnap = byMetric.get("onchain_liquidity_usd")!;
  const onchainHolderSnap = byMetric.get("onchain_top10_holder_pct")!;

  const buildDeterministicAnalystOutput = (): AnalystOutput => {
    const unavailableDataFields: string[] = [];
    if (spotPriceUsd === null) unavailableDataFields.push("spot_price_usd");
    if (marketCapUsd === null) unavailableDataFields.push("market_cap_usd");
    if (volume24hUsd === null) unavailableDataFields.push("volume_24h_usd");
    if (avgSpreadBps === null) unavailableDataFields.push("exchange_liquidity_spread_bps");
    if (hist.maxDrawdownPct === null) unavailableDataFields.push("historical_30d_price_chart");
    if (solanaInspection?.dataStatus !== "available" && onchain.top10HolderPct === null) {
      unavailableDataFields.push("holder_concentration_pct");
    }
    if (onchain.liquidityUsd === null) unavailableDataFields.push("onchain_dex_liquidity_usd");
    if (!onchainInfoAvailable) unavailableDataFields.push("token_security_flags");
    unavailableDataFields.push("smart_contract_security_audit");

    const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
    const topPool = onchain.topPools[0];
    const onchainLiquiditySentence =
      onchain.liquidityUsd !== null
        ? ` Solana DEX liquidity (CoinGecko onchain) totals ${usd(onchain.liquidityUsd)}${
            topPool?.reserveUsd != null ? `; deepest pool ${topPool.name ?? topPool.address} holds ${usd(topPool.reserveUsd)}` : ""
          }.`
        : "";

    const turnoverPct =
      marketCapUsd && marketCapUsd > 0 && volume24hUsd !== null
        ? (volume24hUsd / marketCapUsd) * 100
        : null;

    let recommendation: AnalystOutput["recommendation"] = "investigate";
    let confidence = 0.62;

    if (spotPriceUsd === null) {
      recommendation = "caution";
      confidence = 0.25;
    } else if (hist.maxDrawdownPct !== null && hist.maxDrawdownPct > 45) {
      recommendation = "caution";
      confidence = 0.54;
    } else if (
      spotPriceUsd > 0 &&
      (volume24hUsd ?? 0) >= 1_000_000 &&
      (marketCapUsd ?? 0) >= 20_000_000 &&
      (hist.maxDrawdownPct ?? 0) <= 30
    ) {
      recommendation = "approve";
      confidence = 0.74;
    }

    const citedClaims: CitedClaim[] = [
      claimFromSnapshot(
        priceSnap,
        spotPriceUsd !== null
          ? `Observed spot price for ${params.proposal.tokenSymbol} is $${spotPriceUsd.toFixed(6)} USD via CoinGecko.`
          : `Spot price for ${params.proposal.tokenSymbol} is currently unavailable from CoinGecko.`
      ),
      claimFromSnapshot(
        volSnap,
        volume24hUsd !== null
          ? `Reported 24h global trading volume is $${Math.round(volume24hUsd).toLocaleString("en-US")} USD.`
          : `Reported 24h trading volume is unavailable from CoinGecko.`
      ),
      claimFromSnapshot(
        mcapSnap,
        marketCapUsd !== null
          ? `Reported market capitalization is $${Math.round(marketCapUsd).toLocaleString("en-US")} USD.`
          : `Market capitalization is unavailable from CoinGecko.`
      ),
      claimFromSnapshot(
        ddSnap,
        hist.maxDrawdownPct !== null
          ? `30-day historical max peak-to-trough drawdown measured ${hist.maxDrawdownPct}% with ${hist.dailyVolatilityPct ?? "n/a"}% interval volatility.`
          : `30-day historical price series is unavailable from CoinGecko.`
      ),
      claimFromSnapshot(
        holderSnap,
        solanaInspection?.top5HolderConcentrationPct !== null &&
          solanaInspection?.top5HolderConcentrationPct !== undefined
          ? `Top 5 Solana Devnet accounts hold ${solanaInspection.top5HolderConcentrationPct}% of supply.`
          : `Solana Devnet holder concentration is unavailable (${solanaInspection?.unavailableReason ?? "no verified Devnet mint"}).`
      ),
      claimFromSnapshot(
        liquiditySnap,
        onchain.liquidityUsd !== null
          ? `${params.proposal.tokenSymbol} has ${usd(onchain.liquidityUsd)} of Solana DEX liquidity across its pools (CoinGecko onchain).`
          : `Solana DEX liquidity for ${params.proposal.tokenSymbol} is unavailable from CoinGecko onchain data.`
      ),
      claimFromSnapshot(
        onchainHolderSnap,
        onchain.top10HolderPct !== null
          ? `Top 10 Solana holders control ${onchain.top10HolderPct}% of supply${
              onchain.holderCount !== null ? ` across ${onchain.holderCount.toLocaleString("en-US")} holders` : ""
            } (CoinGecko onchain).`
          : `Solana holder distribution for ${params.proposal.tokenSymbol} is unavailable from CoinGecko onchain data.`
      ),
    ];

    return {
      recommendation,
      confidence,
      thesisSummary:
        spotPriceUsd !== null
          ? `${params.proposal.tokenName} (${params.proposal.tokenSymbol}) trades at $${spotPriceUsd.toFixed(
              4
            )} with 24h volume of ${
              volume24hUsd !== null ? `$${Math.round(volume24hUsd).toLocaleString("en-US")}` : "unavailable"
            } and 30d drawdown of ${
              hist.maxDrawdownPct !== null ? `${hist.maxDrawdownPct}%` : "unavailable"
            }. Fundamental momentum warrants review against liquidity and Devnet evidence gaps.`
          : `CoinGecko spot and market detail data for ${params.proposal.tokenSymbol} was unavailable at ${detailRes.observedAt}; analyst cannot establish fair valuation without verified market data.`,
      priceAndVolumeAnalysis:
        `Price return over 30d is ${
          hist.periodReturnPct !== null ? `${hist.periodReturnPct}%` : "unavailable"
        }; 24h change is ${change24hPct !== null ? `${change24hPct.toFixed(2)}%` : "unavailable"}; ` +
        `volume/mcap turnover is ${turnoverPct !== null ? `${turnoverPct.toFixed(2)}%` : "unavailable"}.`,
      liquidityAssessment:
        (avgSpreadBps !== null
          ? `Across ${usableTickers.length} non-stale CoinGecko tickers, average bid-ask spread is ${avgSpreadBps} bps and top-5 reported venue volume totals $${(
              tickerDepthProxyUsd ?? 0
            ).toLocaleString("en-US")}. Note: Mainnet/CEX ticker volume does not guarantee Solana Devnet AMM pool depth.`
          : `Exchange ticker bid-ask spread and orderbook liquidity metrics are unavailable from CoinGecko for this asset.`) + onchainLiquiditySentence,
      holderConcentrationStatus:
        solanaInspection?.dataStatus === "available" || onchain.top10HolderPct !== null
          ? "available"
          : "unavailable",
      holderConcentrationNotes:
        onchain.top10HolderPct !== null
          ? `CoinGecko onchain: top 10 holders control ${onchain.top10HolderPct}% of supply${
              onchain.holderCount !== null ? ` across ${onchain.holderCount.toLocaleString("en-US")} holders` : ""
            }.`
          : solanaInspection?.dataStatus === "available"
          ? `Devnet SPL supply=${solanaInspection.totalSupplyUi?.toLocaleString("en-US")} across ${solanaInspection.largestAccountsCount} top accounts; top-5 concentration=${solanaInspection.top5HolderConcentrationPct}%.`
          : `Holder concentration unavailable: ${
              solanaInspection?.unavailableReason ??
              "CoinGecko does not report on-chain SPL holder distribution and no verified Devnet mint supply was found."
            }`,
      securityInfoStatus: onchainInfoAvailable ? "available" : "unavailable",
      securitySignals: onchainInfoAvailable
        ? describeSecuritySignals(onchain)
        : [
            "CoinGecko onchain token info was unavailable; mint/freeze authority and honeypot status are unverified.",
          ],
      unavailableDataFields,
      citedClaims,
    };
  };

  const generated = await generateValidatedJsonWithRepair<AnalystOutput>({
    request: {
      role: "analyst",
      systemPrompt:
        "You are Analyst, conducting independent due diligence for a Solana investment committee. Cite ONLY evidenceSnapshotId values from the provided snapshots. If a snapshot has dataStatus='unavailable', set claim.value=null and list it in unavailableDataFields. Never fabricate liquidity, holder concentration, or security audits. Return ONLY valid JSON matching AnalystOutputSchema.",
      userPrompt: JSON.stringify({
        proposal: {
          id: params.proposal.id,
          symbol: params.proposal.tokenSymbol,
          name: params.proposal.tokenName,
          coingeckoId,
          proposedAmountUsd: params.proposal.proposedAmountUsd,
        },
        evidenceSnapshots: evidenceSnapshots.map((s) => ({
          id: s.id,
          metricName: s.metricName,
          metricValue: s.metricValue,
          metricUnit: s.metricUnit,
          dataStatus: s.dataStatus,
          source: s.source,
          endpointRef: s.endpointRef,
          observedAt: s.observedAt,
          rawPayload: s.rawPayload,
        })),
        computedHistorical: hist,
      }),
      schema: AnalystOutputSchema,
    },
    deterministicBuilder: buildDeterministicAnalystOutput,
    customInvoker: params.customInvoker,
  });

  const verification = verifyCitedClaimsAgainstEvidence(
    generated.data.citedClaims,
    evidenceSnapshots
  );
  if (!verification.valid) {
    throw new Error(`Analyst evidence citation verification failed: ${verification.errors.join("; ")}`);
  }

  // Deterministically pin unavailable status flags so external LLMs cannot mask missing data
  const pinnedHolderStatus: AnalystOutput["holderConcentrationStatus"] =
    solanaInspection?.dataStatus === "available" ? "available" : "unavailable";
  const pinnedUnavailable = Array.from(
    new Set([
      ...generated.data.unavailableDataFields,
      ...(spotPriceUsd === null ? ["spot_price_usd"] : []),
      ...(avgSpreadBps === null ? ["exchange_liquidity_spread_bps"] : []),
      ...(hist.maxDrawdownPct === null ? ["historical_30d_price_chart"] : []),
      ...(pinnedHolderStatus === "unavailable" ? ["holder_concentration_pct"] : []),
      "smart_contract_security_audit",
    ])
  );

  const pinnedOutput: AnalystOutput = {
    ...generated.data,
    holderConcentrationStatus: pinnedHolderStatus,
    securityInfoStatus: "unavailable",
    unavailableDataFields: pinnedUnavailable,
  };

  // Ensure spread snapshot is kept in provenance
  const evidenceIds = Array.from(
    new Set([
      ...pinnedOutput.citedClaims.map((c) => c.evidenceSnapshotId),
      spreadSnap.id,
    ])
  );

  const report = await insertAgentReport({
    proposalId: params.proposal.id,
    agentType: "analyst",
    modelId: generated.modelId,
    recommendation: pinnedOutput.recommendation,
    confidence: pinnedOutput.confidence,
    summary: pinnedOutput.thesisSummary,
    reasoning: pinnedOutput as unknown as Record<string, unknown>,
    evidenceIds,
  });

  return {
    output: pinnedOutput,
    report,
    evidenceSnapshots,
    modelId: generated.modelId,
    provider: generated.provider,
    latencyMs: generated.latencyMs,
    tokenUsage: generated.tokenUsage,
    discoveredSolanaMint: effectiveMint ?? null,
  };
}
