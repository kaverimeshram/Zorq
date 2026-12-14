import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { parseServerEnv } from "@/lib/config/env";

const RaydiumPoolMintSchema = z.object({
  address: z.string(),
  symbol: z.string().optional(),
  decimals: z.number().int().min(0).max(18),
});

const RaydiumPoolItemSchema = z.object({
  id: z.string().min(1),
  type: z.string().optional(),
  mintA: RaydiumPoolMintSchema,
  mintB: RaydiumPoolMintSchema,
  mintAmountA: z.number().nonnegative(),
  mintAmountB: z.number().nonnegative(),
  tvl: z.number().nonnegative().optional(),
  price: z.number().positive().optional(),
  feeRate: z.number().nonnegative().optional(),
});

const RaydiumPoolsResponseSchema = z.object({
  success: z.boolean(),
  data: z
    .object({
      data: z.array(RaydiumPoolItemSchema).optional(),
    })
    .optional(),
});

export interface DevnetAmmPoolQuote {
  available: boolean;
  provider: string;
  poolId: string | null;
  poolTvlUsd: number | null;
  quotePriceUsd: number | null;
  expectedOutputRaw: string | null;
  expectedSlippageBps: number | null;
  priceImpactBps: number | null;
  observedAt: string;
  reason: string;
}

/**
 * Queries genuine Solana Devnet AMM pool state (Raydium Devnet API v3 or configured endpoint).
 * Computes real constant-product output and price impact when an active Devnet pool has liquidity.
 * NEVER fabricates quotes when no active Devnet pool exists or the endpoint is unreachable.
 */
export async function fetchDevnetAmmPoolQuote(params: {
  inputMint: string;
  outputMint: string;
  amountUsd: number;
  marketReferencePriceUsd: number;
  outputDecimals?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<DevnetAmmPoolQuote> {
  const observedAt = new Date().toISOString();

  try {
    new PublicKey(params.inputMint);
    new PublicKey(params.outputMint);
  } catch {
    return {
      available: false,
      provider: "raydium_devnet_v3",
      poolId: null,
      poolTvlUsd: null,
      quotePriceUsd: null,
      expectedOutputRaw: null,
      expectedSlippageBps: null,
      priceImpactBps: null,
      observedAt,
      reason: "Invalid Solana SPL mint address for Devnet AMM pool lookup.",
    };
  }

  if (params.inputMint === params.outputMint) {
    return {
      available: false,
      provider: "raydium_devnet_v3",
      poolId: null,
      poolTvlUsd: null,
      quotePriceUsd: null,
      expectedOutputRaw: null,
      expectedSlippageBps: null,
      priceImpactBps: null,
      observedAt,
      reason: "Input and output mints are identical; swap pool not applicable.",
    };
  }

  const env = parseServerEnv();
  const baseUrl = env.devnetAmmApiUrl.replace(/\/+$/, "");
  const query = new URLSearchParams({
    mint1: params.inputMint,
    mint2: params.outputMint,
    poolType: "standard",
    poolSortField: "liquidity",
    sortType: "desc",
    pageSize: "1",
    page: "1",
  });
  const url = `${baseUrl}/pools/info/mint?${query.toString()}`;
  const fetchFn = params.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 5000);

  try {
    const res = await fetchFn(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        available: false,
        provider: "raydium_devnet_v3",
        poolId: null,
        poolTvlUsd: null,
        quotePriceUsd: null,
        expectedOutputRaw: null,
        expectedSlippageBps: null,
        priceImpactBps: null,
        observedAt,
        reason: `Devnet AMM pool API returned HTTP ${res.status}; no live Devnet swap quote available.`,
      };
    }

    const rawJson: unknown = await res.json();
    const parsed = RaydiumPoolsResponseSchema.safeParse(rawJson);
    const pool = parsed.success ? parsed.data.data?.data?.[0] : undefined;

    if (!pool || pool.mintAmountA <= 0 || pool.mintAmountB <= 0) {
      return {
        available: false,
        provider: "raydium_devnet_v3",
        poolId: null,
        poolTvlUsd: null,
        quotePriceUsd: null,
        expectedOutputRaw: null,
        expectedSlippageBps: null,
        priceImpactBps: null,
        observedAt,
        reason:
          "No active Devnet AMM liquidity pool with positive reserves exists for this mint pair.",
      };
    }

    const inputIsA = pool.mintA.address === params.inputMint;
    const reserveIn = inputIsA ? pool.mintAmountA : pool.mintAmountB;
    const reserveOut = inputIsA ? pool.mintAmountB : pool.mintAmountA;
    const outDecimals = inputIsA
      ? pool.mintB.decimals
      : params.outputDecimals ?? pool.mintA.decimals;

    // Constant-product AMM estimate with 0.25% default fee when pool omits feeRate
    const feeRate = pool.feeRate ?? 0.0025;
    const effectiveIn = params.amountUsd * (1 - feeRate);
    const outUi = (reserveOut * effectiveIn) / (reserveIn + effectiveIn);
    if (!Number.isFinite(outUi) || outUi <= 0) {
      return {
        available: false,
        provider: "raydium_devnet_v3",
        poolId: pool.id,
        poolTvlUsd: pool.tvl ?? null,
        quotePriceUsd: null,
        expectedOutputRaw: null,
        expectedSlippageBps: null,
        priceImpactBps: null,
        observedAt,
        reason: "Devnet pool reserves insufficient to produce a positive swap output.",
      };
    }

    const quotePriceUsd = params.amountUsd / outUi;
    const spotOutUi = reserveOut * (params.amountUsd / reserveIn);
    const priceImpactBps = Math.max(
      0,
      Math.round(((spotOutUi - outUi) / Math.max(spotOutUi, 1e-12)) * 10_000)
    );
    const vsCoinGeckoBps = Math.round(
      (Math.abs(quotePriceUsd - params.marketReferencePriceUsd) /
        Math.max(params.marketReferencePriceUsd, 1e-12)) *
        10_000
    );

    return {
      available: true,
      provider: "raydium_devnet_v3",
      poolId: pool.id,
      poolTvlUsd: pool.tvl ?? null,
      quotePriceUsd: Number(quotePriceUsd.toFixed(6)),
      expectedOutputRaw: String(Math.max(1, Math.round(outUi * 10 ** outDecimals))),
      expectedSlippageBps: Math.max(priceImpactBps, vsCoinGeckoBps),
      priceImpactBps,
      observedAt,
      reason: `Verified live Devnet AMM pool ${pool.id} with positive reserves.`,
    };
  } catch (err) {
    return {
      available: false,
      provider: "raydium_devnet_v3",
      poolId: null,
      poolTvlUsd: null,
      quotePriceUsd: null,
      expectedOutputRaw: null,
      expectedSlippageBps: null,
      priceImpactBps: null,
      observedAt,
      reason: `Devnet AMM pool lookup unavailable (${
        err instanceof Error ? err.message : "network error"
      }).`,
    };
  } finally {
    clearTimeout(timer);
  }
}
