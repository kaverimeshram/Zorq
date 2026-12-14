import { parseServerEnv } from "@/lib/config/env";
import { SOLANA_ADDRESS_REGEX } from "@/lib/market/onchain";
import { COINGECKO_ID_REGEX } from "@/lib/schemas/api";
import {
  CoinDetailResponseSchema,
  CoinsMarketsResponseSchema,
  MarketChartResponseSchema,
  OnchainTokenDataResponseSchema,
  OnchainTokenInfoResponseSchema,
  OnchainTrendingPoolsResponseSchema,
  SearchResponseSchema,
  SimplePriceResponseSchema,
  TrendingResponseSchema,
  type CoinDetail,
  type MarketChart,
  type MarketCoin,
  type MarketDataError,
  type MarketFetchResult,
  type OnchainTokenData,
  type OnchainTokenInfo,
  type SearchCoinItem,
  type SimplePriceMap,
} from "@/lib/schemas/market";
import { toFiniteNumber } from "@/lib/market/onchain";
import type { DataStatus } from "@/types/domain";
import type { z } from "zod";

export const DEFAULT_MARKET_CACHE_TTL_MS = 300_000; // 5 min for discovery & charts
export const DEFAULT_PRICE_CACHE_TTL_MS = 60_000; // 60s for spot price
export const DEFAULT_ANALYST_MAX_AGE_SECONDS = 900; // 15 min
export const DEFAULT_TREASURER_MAX_AGE_SECONDS = 120; // 2 min

export interface CoinGeckoClientOptions {
  baseUrl?: string;
  apiKey?: string | null;
  isPro?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface CacheEntry<T> {
  value: T;
  observedAt: string;
  expiresAtMs: number;
}

/** A Solana token surfaced by an on-chain trending pool (the long tail of DEX-traded tokens). */
export interface OnchainPoolCandidate {
  mint: string;
  coingeckoId: string | null;
  symbol: string;
  name: string;
  poolAddress: string;
  poolName: string;
  poolCreatedAt: string | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
}

export interface TrendingCoinCandidate {
  id: string;
  symbol: string;
  name: string;
  marketCapRank: number | null;
  score: number | null;
  priceUsd: number | null;
}

export function evaluateFreshness(
  observedAtIso: string,
  maxAgeSeconds: number,
  nowMs: number = Date.now()
): DataStatus {
  const observedMs = Date.parse(observedAtIso);
  if (!Number.isFinite(observedMs)) {
    return "unavailable";
  }
  const ageSeconds = (nowMs - observedMs) / 1000;
  return ageSeconds > maxAgeSeconds ? "stale" : "available";
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class CoinGeckoClient {
  private readonly baseUrl: string;
  private readonly apiKey: string | null;
  private readonly isPro: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly cache = new Map<string, CacheEntry<unknown>>();

  constructor(options: CoinGeckoClientOptions = {}) {
    const env = parseServerEnv();
    const rawBaseUrl = options.baseUrl ?? env.coingeckoApiBaseUrl;
    this.baseUrl = rawBaseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey !== undefined ? options.apiKey : env.coingeckoApiKey;
    this.isPro = options.isPro !== undefined ? options.isPro : env.coingeckoIsPro;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.maxRetries = options.maxRetries ?? 1;
    this.retryDelayMs = options.retryDelayMs ?? 300;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? defaultSleep;
  }

  clearCache(): void {
    this.cache.clear();
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (this.apiKey) {
      headers[this.isPro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = this.apiKey;
    }
    return headers;
  }

  private async requestWithSchema<T>(params: {
    cacheKey: string;
    pathAndQuery: string;
    endpointRef: string;
    assetId: string;
    schema: z.ZodType<T, z.ZodTypeDef, unknown>;
    ttlMs: number;
    forceRefresh?: boolean;
  }): Promise<MarketFetchResult<T>> {
    const currentMs = this.now();
    if (!params.forceRefresh) {
      const hit = this.cache.get(params.cacheKey) as CacheEntry<T> | undefined;
      if (hit && hit.expiresAtMs > currentMs) {
        return {
          status: "available",
          data: hit.value,
          source: "coingecko",
          endpointRef: params.endpointRef,
          assetId: params.assetId,
          observedAt: hit.observedAt,
          cached: true,
        };
      }
    }

    const url = `${this.baseUrl}${params.pathAndQuery}`;
    let lastError: MarketDataError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(url, {
          method: "GET",
          headers: this.buildHeaders(),
          signal: controller.signal,
          cache: "no-store",
        });

        if (res.status === 429) {
          lastError = {
            code: "RATE_LIMITED",
            message: "CoinGecko API rate limit (HTTP 429) exceeded",
            httpStatus: 429,
          };
          if (attempt < this.maxRetries) {
            await this.sleep(this.retryDelayMs);
            continue;
          }
          break;
        }

        if (!res.ok) {
          lastError = {
            code: "HTTP_ERROR",
            message: `CoinGecko returned HTTP ${res.status}`,
            httpStatus: res.status,
          };
          if (res.status >= 500 && attempt < this.maxRetries) {
            await this.sleep(this.retryDelayMs);
            continue;
          }
          break;
        }

        let rawJson: unknown;
        try {
          rawJson = await res.json();
        } catch {
          lastError = {
            code: "INVALID_JSON",
            message: "CoinGecko returned malformed JSON",
            httpStatus: res.status,
          };
          break;
        }

        const parsed = params.schema.safeParse(rawJson);
        if (!parsed.success) {
          lastError = {
            code: "SCHEMA_VALIDATION_FAILED",
            message: `CoinGecko response failed schema validation: ${parsed.error.issues[0]?.message ?? "invalid payload"}`,
            httpStatus: res.status,
          };
          break;
        }

        const observedAt = new Date(this.now()).toISOString();
        this.cache.set(params.cacheKey, {
          value: parsed.data,
          observedAt,
          expiresAtMs: this.now() + params.ttlMs,
        });

        return {
          status: "available",
          data: parsed.data,
          source: "coingecko",
          endpointRef: params.endpointRef,
          assetId: params.assetId,
          observedAt,
          cached: false,
        };
      } catch (err) {
        const isAbort = err instanceof Error && err.name === "AbortError";
        lastError = {
          code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
          message: isAbort
            ? `CoinGecko request timed out after ${this.timeoutMs}ms`
            : err instanceof Error
              ? err.message
              : "Network error reaching CoinGecko",
        };
        if (attempt < this.maxRetries) {
          await this.sleep(this.retryDelayMs);
          continue;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      status: "unavailable",
      data: null,
      source: "coingecko",
      endpointRef: params.endpointRef,
      assetId: params.assetId,
      observedAt: new Date(this.now()).toISOString(),
      cached: false,
      error: lastError ?? {
        code: "NETWORK_ERROR",
        message: "CoinGecko request failed",
      },
    };
  }

  async ping(): Promise<{ ok: boolean; error?: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/ping`, {
        method: "GET",
        headers: this.buildHeaders(),
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        return { ok: false, error: `HTTP ${res.status}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "CoinGecko unreachable" };
    } finally {
      clearTimeout(timer);
    }
  }

  async getTrending(forceRefresh = false): Promise<MarketFetchResult<TrendingCoinCandidate[]>> {
    const res = await this.requestWithSchema({
      cacheKey: "trending",
      pathAndQuery: "/search/trending",
      endpointRef: "/api/v3/search/trending",
      assetId: "trending",
      schema: TrendingResponseSchema,
      ttlMs: DEFAULT_MARKET_CACHE_TTL_MS,
      forceRefresh,
    });

    if (res.status !== "available" || !res.data) {
      return { ...res, data: null };
    }

    const candidates: TrendingCoinCandidate[] = res.data.coins.map((entry) => ({
      id: entry.item.id,
      symbol: entry.item.symbol.toUpperCase(),
      name: entry.item.name,
      marketCapRank: entry.item.market_cap_rank ?? null,
      score: entry.item.score ?? null,
      priceUsd: entry.item.data?.price ?? null,
    }));

    return { ...res, data: candidates };
  }

  /** Trending Solana DEX pools (GeckoTerminal) with their base tokens: where long-tail activity is right now. */
  async getOnchainTrendingPools(forceRefresh = false): Promise<MarketFetchResult<OnchainPoolCandidate[]>> {
    const res = await this.requestWithSchema({
      cacheKey: "onchain-trending-pools:solana",
      pathAndQuery: "/onchain/networks/solana/trending_pools?include=base_token&duration=24h&page=1",
      endpointRef: "/api/v3/onchain/networks/solana/trending_pools",
      assetId: "solana-trending-pools",
      schema: OnchainTrendingPoolsResponseSchema,
      ttlMs: DEFAULT_MARKET_CACHE_TTL_MS,
      forceRefresh,
    });
    if (res.status !== "available" || !res.data) {
      return { ...res, data: null };
    }
    const tokens = new Map(res.data.included.map((t) => [t.id, t.attributes]));
    const seen = new Set<string>();
    const candidates: OnchainPoolCandidate[] = [];
    for (const pool of res.data.data) {
      const tokenId = pool.relationships?.base_token?.data?.id;
      const token = tokenId ? tokens.get(tokenId) : undefined;
      if (!token || !SOLANA_ADDRESS_REGEX.test(token.address) || seen.has(token.address)) continue;
      seen.add(token.address);
      const a = pool.attributes;
      candidates.push({
        mint: token.address,
        coingeckoId: token.coingecko_coin_id ?? null,
        symbol: (token.symbol ?? "").toUpperCase() || token.address.slice(0, 4),
        name: token.name ?? token.symbol ?? token.address,
        poolAddress: a.address,
        poolName: a.name,
        poolCreatedAt: a.pool_created_at ?? null,
        liquidityUsd: toFiniteNumber(a.reserve_in_usd),
        volume24hUsd: toFiniteNumber(a.volume_usd?.h24),
        priceUsd: toFiniteNumber(a.base_token_price_usd),
        priceChange24hPct: toFiniteNumber(a.price_change_percentage?.h24),
        fdvUsd: toFiniteNumber(a.fdv_usd),
        marketCapUsd: toFiniteNumber(a.market_cap_usd),
      });
    }
    return { ...res, data: candidates };
  }

  async getMarkets(params: {
    ids?: string[];
    category?: string;
    perPage?: number;
    forceRefresh?: boolean;
  }): Promise<MarketFetchResult<MarketCoin[]>> {
    const search = new URLSearchParams({
      vs_currency: "usd",
      order: "volume_desc",
      per_page: String(params.perPage ?? 20),
      page: "1",
      sparkline: "false",
      price_change_percentage: "24h",
    });
    if (params.ids && params.ids.length > 0) {
      search.set("ids", params.ids.join(","));
    } else if (params.category) {
      search.set("category", params.category);
    }

    const cacheKey = `markets:${params.category ?? "all"}:${params.ids?.join(",") ?? ""}:${params.perPage ?? 20}`;
    return this.requestWithSchema({
      cacheKey,
      pathAndQuery: `/coins/markets?${search.toString()}`,
      endpointRef: "/api/v3/coins/markets",
      assetId: params.ids?.join(",") || params.category || "markets",
      schema: CoinsMarketsResponseSchema,
      ttlMs: DEFAULT_MARKET_CACHE_TTL_MS,
      forceRefresh: params.forceRefresh,
    });
  }

  async getCoinDetail(coinId: string, forceRefresh = false): Promise<MarketFetchResult<CoinDetail>> {
    const trimmedId = coinId.trim();
    if (!COINGECKO_ID_REGEX.test(trimmedId)) {
      return {
        status: "unavailable",
        data: null,
        source: "coingecko",
        endpointRef: "/api/v3/coins/invalid",
        assetId: trimmedId,
        observedAt: new Date(this.now()).toISOString(),
        cached: false,
        error: {
          code: "SCHEMA_VALIDATION_FAILED",
          message: `Invalid CoinGecko ID: ${trimmedId}`,
        },
      };
    }
    const safeId = encodeURIComponent(trimmedId);
    const search = new URLSearchParams({
      localization: "false",
      tickers: "true",
      market_data: "true",
      community_data: "false",
      developer_data: "false",
      sparkline: "false",
    });

    return this.requestWithSchema({
      cacheKey: `coin:${safeId}`,
      pathAndQuery: `/coins/${safeId}?${search.toString()}`,
      endpointRef: `/api/v3/coins/${safeId}`,
      assetId: trimmedId,
      schema: CoinDetailResponseSchema,
      ttlMs: DEFAULT_MARKET_CACHE_TTL_MS,
      forceRefresh,
    });
  }

  async getMarketChart(
    coinId: string,
    days: number = 30,
    forceRefresh = false
  ): Promise<MarketFetchResult<MarketChart>> {
    const trimmedId = coinId.trim();
    if (!COINGECKO_ID_REGEX.test(trimmedId)) {
      return {
        status: "unavailable",
        data: null,
        source: "coingecko",
        endpointRef: "/api/v3/coins/invalid/market_chart",
        assetId: trimmedId,
        observedAt: new Date(this.now()).toISOString(),
        cached: false,
        error: {
          code: "SCHEMA_VALIDATION_FAILED",
          message: `Invalid CoinGecko ID: ${trimmedId}`,
        },
      };
    }
    const safeId = encodeURIComponent(trimmedId);
    const search = new URLSearchParams({
      vs_currency: "usd",
      days: String(days),
    });

    return this.requestWithSchema({
      cacheKey: `chart:${safeId}:${days}`,
      pathAndQuery: `/coins/${safeId}/market_chart?${search.toString()}`,
      endpointRef: `/api/v3/coins/${safeId}/market_chart`,
      assetId: trimmedId,
      schema: MarketChartResponseSchema,
      ttlMs: DEFAULT_MARKET_CACHE_TTL_MS,
      forceRefresh,
    });
  }

  async searchCoins(
    query: string,
    forceRefresh = false
  ): Promise<MarketFetchResult<SearchCoinItem[]>> {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        status: "unavailable",
        data: null,
        source: "coingecko",
        endpointRef: "/api/v3/search",
        assetId: trimmed,
        observedAt: new Date(this.now()).toISOString(),
        cached: false,
        error: {
          code: "SCHEMA_VALIDATION_FAILED",
          message: "Search query must not be empty",
        },
      };
    }

    const encoded = encodeURIComponent(trimmed);
    const res = await this.requestWithSchema({
      cacheKey: `search:${trimmed.toLowerCase()}`,
      pathAndQuery: `/search?query=${encoded}`,
      endpointRef: "/api/v3/search",
      assetId: trimmed,
      schema: SearchResponseSchema,
      ttlMs: DEFAULT_MARKET_CACHE_TTL_MS,
      forceRefresh,
    });

    if (res.status !== "available" || !res.data) {
      return { ...res, data: null };
    }
    return { ...res, data: res.data.coins };
  }

  private invalidOnchainAddress<T>(endpointRef: string, address: string): MarketFetchResult<T> {
    return {
      status: "unavailable",
      data: null,
      source: "coingecko",
      endpointRef,
      assetId: address,
      observedAt: new Date(this.now()).toISOString(),
      cached: false,
      error: {
        code: "SCHEMA_VALIDATION_FAILED",
        message: "Invalid Solana token address for CoinGecko onchain lookup",
      },
    };
  }

  /** Onchain (GeckoTerminal) token data on Solana mainnet: price, FDV, DEX liquidity and top pools. */
  async getOnchainTokenData(
    address: string,
    forceRefresh = false
  ): Promise<MarketFetchResult<OnchainTokenData>> {
    const trimmed = address.trim();
    const endpointRef = `/api/v3/onchain/networks/solana/tokens/${trimmed}`;
    if (!SOLANA_ADDRESS_REGEX.test(trimmed)) return this.invalidOnchainAddress(endpointRef, trimmed);
    return this.requestWithSchema({
      cacheKey: `onchain-token:${trimmed}`,
      pathAndQuery: `/onchain/networks/solana/tokens/${trimmed}?include=top_pools`,
      endpointRef,
      assetId: trimmed,
      schema: OnchainTokenDataResponseSchema,
      ttlMs: DEFAULT_PRICE_CACHE_TTL_MS,
      forceRefresh,
    });
  }

  /** Onchain token info on Solana mainnet: holder distribution, mint/freeze authority, honeypot flag and GT score. */
  async getOnchainTokenInfo(
    address: string,
    forceRefresh = false
  ): Promise<MarketFetchResult<OnchainTokenInfo>> {
    const trimmed = address.trim();
    const endpointRef = `/api/v3/onchain/networks/solana/tokens/${trimmed}/info`;
    if (!SOLANA_ADDRESS_REGEX.test(trimmed)) return this.invalidOnchainAddress(endpointRef, trimmed);
    return this.requestWithSchema({
      cacheKey: `onchain-info:${trimmed}`,
      pathAndQuery: `/onchain/networks/solana/tokens/${trimmed}/info`,
      endpointRef,
      assetId: trimmed,
      schema: OnchainTokenInfoResponseSchema,
      ttlMs: DEFAULT_MARKET_CACHE_TTL_MS,
      forceRefresh,
    });
  }

  async getSimplePrice(
    coinIds: string[],
    forceRefresh = false
  ): Promise<MarketFetchResult<SimplePriceMap>> {
    const normalized = coinIds
      .map((id) => id.trim())
      .filter((id) => COINGECKO_ID_REGEX.test(id));
    if (normalized.length === 0) {
      return {
        status: "unavailable",
        data: null,
        source: "coingecko",
        endpointRef: "/api/v3/simple/price",
        assetId: coinIds.join(","),
        observedAt: new Date(this.now()).toISOString(),
        cached: false,
        error: {
          code: "SCHEMA_VALIDATION_FAILED",
          message: "No valid CoinGecko IDs supplied for simple/price",
        },
      };
    }
    const search = new URLSearchParams({
      ids: normalized.join(","),
      vs_currencies: "usd",
      include_market_cap: "true",
      include_24hr_vol: "true",
      include_24hr_change: "true",
      include_last_updated_at: "true",
    });

    return this.requestWithSchema({
      cacheKey: `simple:${normalized.slice().sort().join(",")}`,
      pathAndQuery: `/simple/price?${search.toString()}`,
      endpointRef: "/api/v3/simple/price",
      assetId: normalized.join(","),
      schema: SimplePriceResponseSchema,
      ttlMs: DEFAULT_PRICE_CACHE_TTL_MS,
      forceRefresh,
    });
  }
}

let sharedClient: CoinGeckoClient | null = null;
let sharedClientSig: string | null = null;

export function getCoinGeckoClient(): CoinGeckoClient {
  const env = parseServerEnv();
  const sig = `${env.coingeckoApiBaseUrl}|${env.coingeckoIsPro}|${env.coingeckoApiKey ?? ""}`;
  if (!sharedClient || sharedClientSig !== sig) {
    sharedClient = new CoinGeckoClient({
      baseUrl: env.coingeckoApiBaseUrl,
      apiKey: env.coingeckoApiKey,
      isPro: env.coingeckoIsPro,
    });
    sharedClientSig = sig;
  }
  return sharedClient;
}
