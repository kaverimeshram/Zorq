import { z } from "zod";
import type { DataStatus } from "@/types/domain";

export const TrendingCoinItemSchema = z.object({
  item: z.object({
    id: z.string().min(1),
    coin_id: z.number().int().optional(),
    name: z.string().min(1),
    symbol: z.string().min(1),
    market_cap_rank: z.number().nullable().optional(),
    thumb: z.string().optional(),
    score: z.number().optional(),
    data: z
      .object({
        price: z.number().nullable().optional(),
        market_cap: z.string().nullable().optional(),
        total_volume: z.string().nullable().optional(),
        price_change_percentage_24h: z.record(z.string(), z.number().nullable()).optional(),
      })
      .optional(),
  }),
});

export const TrendingResponseSchema = z.object({
  coins: z.array(TrendingCoinItemSchema),
});

export const MarketCoinSchema = z.object({
  id: z.string().min(1),
  symbol: z.string().min(1),
  name: z.string().min(1),
  current_price: z.number().nonnegative().nullable(),
  market_cap: z.number().nonnegative().nullable(),
  market_cap_rank: z.number().int().positive().nullable().optional(),
  total_volume: z.number().nonnegative().nullable(),
  high_24h: z.number().nonnegative().nullable().optional(),
  low_24h: z.number().nonnegative().nullable().optional(),
  price_change_percentage_24h: z.number().nullable(),
  circulating_supply: z.number().nonnegative().nullable().optional(),
  total_supply: z.number().nonnegative().nullable().optional(),
  last_updated: z.string().nullable().optional(),
});

export const CoinsMarketsResponseSchema = z.array(MarketCoinSchema);

export const CoinTickerSchema = z.object({
  base: z.string(),
  target: z.string(),
  bid_ask_spread_percentage: z.number().nullable().optional(),
  converted_volume: z
    .object({
      usd: z.number().nonnegative().nullable().optional(),
    })
    .optional(),
  trust_score: z.string().nullable().optional(),
  is_anomaly: z.boolean().optional(),
  is_stale: z.boolean().optional(),
  market: z
    .object({
      name: z.string().optional(),
      identifier: z.string().optional(),
    })
    .optional(),
});

export const CoinDetailResponseSchema = z.object({
  id: z.string().min(1),
  symbol: z.string().min(1),
  name: z.string().min(1),
  platforms: z.record(z.string(), z.string().nullable().optional()).optional(),
  market_data: z
    .object({
      current_price: z.record(z.string(), z.number().nullable()).optional(),
      market_cap: z.record(z.string(), z.number().nullable()).optional(),
      fully_diluted_valuation: z.record(z.string(), z.number().nullable()).optional(),
      total_volume: z.record(z.string(), z.number().nullable()).optional(),
      price_change_percentage_24h: z.number().nullable().optional(),
      price_change_percentage_7d: z.number().nullable().optional(),
      price_change_percentage_30d: z.number().nullable().optional(),
      circulating_supply: z.number().nonnegative().nullable().optional(),
      total_supply: z.number().nonnegative().nullable().optional(),
    })
    .optional(),
  tickers: z.array(CoinTickerSchema).optional(),
  last_updated: z.string().nullable().optional(),
});

export const MarketChartPointSchema = z.tuple([z.number(), z.number()]);

export const MarketChartResponseSchema = z.object({
  prices: z.array(MarketChartPointSchema),
  market_caps: z.array(MarketChartPointSchema).default([]),
  total_volumes: z.array(MarketChartPointSchema).default([]),
});

export const SearchCoinItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  symbol: z.string().min(1),
  market_cap_rank: z.number().int().positive().nullable().optional(),
  thumb: z.string().optional(),
});

export const SearchResponseSchema = z.object({
  coins: z.array(SearchCoinItemSchema),
});

export type SearchCoinItem = z.infer<typeof SearchCoinItemSchema>;

export const SimplePriceEntrySchema = z.object({
  usd: z.number().nonnegative().nullable().optional(),
  usd_market_cap: z.number().nonnegative().nullable().optional(),
  usd_24h_vol: z.number().nonnegative().nullable().optional(),
  usd_24h_change: z.number().nullable().optional(),
  last_updated_at: z.number().nullable().optional(),
});

export const SimplePriceResponseSchema = z.record(z.string(), SimplePriceEntrySchema);

export type MarketCoin = z.infer<typeof MarketCoinSchema>;
export type CoinDetail = z.infer<typeof CoinDetailResponseSchema>;
export type MarketChart = z.infer<typeof MarketChartResponseSchema>;
export type SimplePriceMap = z.infer<typeof SimplePriceResponseSchema>;

export interface MarketDataError {
  code:
    | "RATE_LIMITED"
    | "TIMEOUT"
    | "NETWORK_ERROR"
    | "HTTP_ERROR"
    | "INVALID_JSON"
    | "SCHEMA_VALIDATION_FAILED";
  message: string;
  httpStatus?: number;
}

export interface MarketFetchResult<T> {
  status: DataStatus;
  data: T | null;
  source: "coingecko" | "solana_devnet_rpc";
  endpointRef: string;
  assetId: string;
  observedAt: string;
  cached: boolean;
  error?: MarketDataError;
}

const OnchainNumeric = z.union([z.string(), z.number()]).nullable().optional();

export const OnchainTokenDataResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z
      .object({
        address: z.string(),
        name: z.string().nullable().optional(),
        symbol: z.string().nullable().optional(),
        price_usd: OnchainNumeric,
        fdv_usd: OnchainNumeric,
        market_cap_usd: OnchainNumeric,
        total_reserve_in_usd: OnchainNumeric,
        volume_usd: z.object({ h24: OnchainNumeric }).partial().nullable().optional(),
      })
      .passthrough(),
  }),
  included: z
    .array(
      z.object({
        id: z.string(),
        type: z.string(),
        attributes: z
          .object({
            address: z.string().optional(),
            name: z.string().nullable().optional(),
            reserve_in_usd: OnchainNumeric,
            pool_created_at: z.string().nullable().optional(),
          })
          .passthrough(),
      })
    )
    .optional(),
});

export const OnchainTokenInfoResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z
      .object({
        address: z.string(),
        gt_score: z.number().nullable().optional(),
        gt_verified: z.boolean().nullable().optional(),
        holders: z
          .object({
            count: z.number().nullable().optional(),
            distribution_percentage: z.record(z.string(), OnchainNumeric).nullable().optional(),
            last_updated: z.string().nullable().optional(),
          })
          .nullable()
          .optional(),
        mint_authority: z.string().nullable().optional(),
        freeze_authority: z.string().nullable().optional(),
        is_honeypot: z.union([z.string(), z.boolean()]).nullable().optional(),
        developer_holding_percentage: OnchainNumeric,
      })
      .passthrough(),
  }),
});

export type OnchainTokenData = z.infer<typeof OnchainTokenDataResponseSchema>;

const numericString = z.union([z.string(), z.number()]).nullable().optional();

export const OnchainTrendingPoolsResponseSchema = z.object({
  data: z.array(
    z.object({
      attributes: z
        .object({
          address: z.string(),
          name: z.string(),
          pool_created_at: z.string().nullable().optional(),
          reserve_in_usd: numericString,
          fdv_usd: numericString,
          market_cap_usd: numericString,
          base_token_price_usd: numericString,
          volume_usd: z.object({ h24: numericString }).partial().nullable().optional(),
          price_change_percentage: z.object({ h24: numericString }).partial().nullable().optional(),
        })
        .passthrough(),
      relationships: z
        .object({
          base_token: z.object({ data: z.object({ id: z.string() }).nullable() }).optional(),
        })
        .passthrough()
        .optional(),
    })
  ),
  included: z
    .array(
      z.object({
        id: z.string(),
        type: z.string(),
        attributes: z
          .object({
            address: z.string(),
            name: z.string().nullable().optional(),
            symbol: z.string().nullable().optional(),
            coingecko_coin_id: z.string().nullable().optional(),
          })
          .passthrough(),
      })
    )
    .optional()
    .default([]),
});
export type OnchainTrendingPools = z.infer<typeof OnchainTrendingPoolsResponseSchema>;
export type OnchainTokenInfo = z.infer<typeof OnchainTokenInfoResponseSchema>;
