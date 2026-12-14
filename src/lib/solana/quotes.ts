import { createHash } from "node:crypto";
import type { CoinGeckoClient } from "@/lib/market/coingecko";
import { evaluateFreshness } from "@/lib/market/coingecko";
import { fetchDevnetAmmPoolQuote } from "@/lib/solana/dex-devnet";
import type { DataStatus, TreasuryPolicy } from "@/types/domain";

export interface RouteQuoteVerification {
  routeId: string;
  quoteStatus: DataStatus;
  marketReferencePriceUsd: number | null;
  quotePriceUsd: number | null;
  expectedSlippageBps: number | null;
  priceImpactBps?: number | null;
  poolId?: string | null;
  inputMint: string;
  outputMint: string;
  inputAmountRaw: string;
  expectedOutputRaw: string;
  quoteFetchedAt: string;
  quoteHash: string;
  note: string;
}

/**
 * Resolves a swap/escrow quote & CoinGecko market reference price on Solana Devnet.
 * Queries real Devnet AMM pools (Raydium Devnet API) for `devnet-amm`;
 * never fabricates Devnet liquidity if a pool does not exist.
 */
export async function fetchVerifiedExecutionQuote(params: {
  coingeckoId: string;
  inputStablecoinMint: string;
  outputTokenMint: string;
  outputDecimals?: number;
  amountUsd: number;
  policy: TreasuryPolicy;
  coingecko: CoinGeckoClient;
  preferredRouteId?: string;
  dexFetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<RouteQuoteVerification> {
  const nowMs = params.nowMs ?? Date.now();
  const routeId =
    params.preferredRouteId && params.policy.approvedRoutes.includes(params.preferredRouteId)
      ? params.preferredRouteId
      : params.policy.approvedRoutes[0] ?? "unapproved";

  const spotRes = await params.coingecko.getSimplePrice([params.coingeckoId], true);
  const entry = spotRes.data?.[params.coingeckoId];
  const refPriceUsd = typeof entry?.usd === "number" && entry.usd > 0 ? entry.usd : null;
  const observedIso =
    typeof entry?.last_updated_at === "number" && entry.last_updated_at > 0
      ? new Date(entry.last_updated_at * 1000).toISOString()
      : spotRes.observedAt;

  const responseFreshness = evaluateFreshness(
    spotRes.observedAt,
    params.policy.maxPriceAgeSeconds,
    nowMs
  );
  const upstreamFreshness = evaluateFreshness(
    observedIso,
    params.policy.maxPriceAgeSeconds,
    nowMs
  );

  const freshness: DataStatus =
    spotRes.status !== "available" || refPriceUsd === null
      ? "unavailable"
      : responseFreshness === "stale" || upstreamFreshness === "stale"
        ? "stale"
        : "available";

  // 6-decimal Test USDC raw amount
  const inputAmountRaw = String(Math.round(params.amountUsd * 1_000_000));

  if (freshness !== "available" || refPriceUsd === null) {
    return {
      routeId,
      quoteStatus: freshness,
      marketReferencePriceUsd: refPriceUsd,
      quotePriceUsd: null,
      expectedSlippageBps: null,
      priceImpactBps: null,
      poolId: null,
      inputMint: params.inputStablecoinMint,
      outputMint: params.outputTokenMint,
      inputAmountRaw,
      expectedOutputRaw: "0",
      quoteFetchedAt: observedIso,
      quoteHash: createHash("sha256")
        .update(`${params.coingeckoId}|${observedIso}|unavailable`)
        .digest("hex"),
      note: `CoinGecko spot price is ${freshness}; cannot prepare Devnet execution quote.`,
    };
  }

  const isAmmRoute = routeId === "devnet-amm";
  const expectedTokenUi = params.amountUsd / refPriceUsd;
  const outDecimals =
    params.outputDecimals ??
    (params.outputTokenMint === "So11111111111111111111111111111111111111112" ? 9 : 6);
  const expectedOutputRaw = String(Math.max(1, Math.round(expectedTokenUi * 10 ** outDecimals)));

  if (isAmmRoute) {
    const dexQuote = await fetchDevnetAmmPoolQuote({
      inputMint: params.inputStablecoinMint,
      outputMint: params.outputTokenMint,
      amountUsd: params.amountUsd,
      marketReferencePriceUsd: refPriceUsd,
      outputDecimals: outDecimals,
      fetchImpl: params.dexFetchImpl,
    });

    if (!dexQuote.available || !dexQuote.quotePriceUsd || !dexQuote.expectedOutputRaw) {
      return {
        routeId,
        quoteStatus: "unavailable",
        marketReferencePriceUsd: refPriceUsd,
        quotePriceUsd: null,
        expectedSlippageBps: null,
        priceImpactBps: dexQuote.priceImpactBps,
        poolId: dexQuote.poolId,
        inputMint: params.inputStablecoinMint,
        outputMint: params.outputTokenMint,
        inputAmountRaw,
        expectedOutputRaw: "0",
        quoteFetchedAt: observedIso,
        quoteHash: createHash("sha256")
          .update(`${params.coingeckoId}|${observedIso}|amm-unavailable`)
          .digest("hex"),
        note: `${dexQuote.reason} Use devnet-test-escrow for verified Devnet infrastructure execution.`,
      };
    }

    const ammQuoteHash = createHash("sha256")
      .update(
        `${routeId}|${dexQuote.poolId}|${params.inputStablecoinMint}|${params.outputTokenMint}|${inputAmountRaw}|${dexQuote.expectedOutputRaw}|${observedIso}`
      )
      .digest("hex");

    return {
      routeId,
      quoteStatus: "available",
      marketReferencePriceUsd: refPriceUsd,
      quotePriceUsd: dexQuote.quotePriceUsd,
      expectedSlippageBps: dexQuote.expectedSlippageBps,
      priceImpactBps: dexQuote.priceImpactBps,
      poolId: dexQuote.poolId,
      inputMint: params.inputStablecoinMint,
      outputMint: params.outputTokenMint,
      inputAmountRaw,
      expectedOutputRaw: dexQuote.expectedOutputRaw,
      quoteFetchedAt: observedIso,
      quoteHash: ammQuoteHash,
      note: dexQuote.reason,
    };
  }

  const quoteHash = createHash("sha256")
    .update(
      `${routeId}|${params.inputStablecoinMint}|${params.outputTokenMint}|${inputAmountRaw}|${refPriceUsd}|${observedIso}`
    )
    .digest("hex");

  return {
    routeId,
    quoteStatus: "available",
    marketReferencePriceUsd: refPriceUsd,
    quotePriceUsd: refPriceUsd,
    expectedSlippageBps: 0,
    priceImpactBps: 0,
    poolId: null,
    inputMint: params.inputStablecoinMint,
    outputMint: params.outputTokenMint,
    inputAmountRaw,
    expectedOutputRaw,
    quoteFetchedAt: observedIso,
    quoteHash,
    note: "Prepared via Devnet Test Escrow reference route anchored to live CoinGecko spot timestamp.",
  };
}
