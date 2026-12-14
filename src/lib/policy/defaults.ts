import type { TreasuryPolicy } from "@/types/domain";

/** Limits of the bootstrap policy template, used until the Chair publishes a version. */
export const DEFAULT_POLICY_LIMITS = {
  maxTradeSizeUsd: 150,
  maxSingleTradePct: 20,
  maxTokenExposurePct: 25,
  minStablecoinReserveUsd: 100,
  minLiquidityUsd: 0,
  maxSlippageBps: 150,
  maxPriceAgeSeconds: 120,
  dailySpendingLimitUsd: 300,
  smallAutoLimitUsd: 25,
  mediumChairLimitUsd: 100,
  autoExecutionEnabled: false,
} as const satisfies Partial<TreasuryPolicy>;
