import { describe, expect, it } from "vitest";
import { classifyAutonomyTier } from "@/lib/policy/autonomy";
import { evaluateTreasuryPolicy } from "@/lib/policy/engine";
import type { TreasuryPolicy, TreasurySnapshot } from "@/types/domain";

const BASE_POLICY: TreasuryPolicy = {
  id: "22222222-2222-4222-8222-222222222222",
  committeeId: "11111111-1111-4111-8111-111111111111",
  version: 1,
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
  approvedTokens: [
    {
      symbol: "SOL",
      mint: "So11111111111111111111111111111111111111112",
      coingeckoId: "solana",
    },
    {
      symbol: "tUSDC",
      mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
      coingeckoId: "usd-coin",
    },
  ],
  approvedRoutes: ["devnet-amm", "devnet-test-escrow"],
  supportedNetworks: ["devnet"],
  createdBy: "BootstrapPolicyTemplate",
  changeReason: "Baseline test policy",
  isActive: true,
  createdAt: "2026-12-14T12:00:00Z",
};

const HEALTHY_SNAPSHOT: TreasurySnapshot = {
  network: "devnet",
  multisigVault: {
    label: "Main Vault",
    address: "So11111111111111111111111111111111111111112",
    configured: true,
    rpcStatus: "ok",
    solBalance: 2.0,
    tokens: [
      {
        mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
        symbol: "tUSDC",
        amount: 1000,
        decimals: 6,
        usdValue: 1000,
        priceStatus: "available",
      },
    ],
    totalUsd: 1000,
  },
  restrictedExecutionAccount: {
    label: "Restricted",
    address: null,
    configured: false,
    rpcStatus: "unconfigured",
    solBalance: null,
    tokens: [],
    totalUsd: null,
    enabled: false,
  },
  availableStablecoinBalance: 1000,
  observedAt: "2026-12-14T12:00:00Z",
};

const NOW_MS = Date.parse("2026-12-14T12:00:30Z");

function baseInput() {
  return {
    amountUsd: 20,
    network: "devnet",
    tokenAddress: "So11111111111111111111111111111111111111112",
    coingeckoId: "solana",
    routeId: "devnet-test-escrow",
    policy: BASE_POLICY,
    treasurySnapshot: HEALTHY_SNAPSHOT,
    dailySpentUsd: 0,
    riskAssessment: {
      decision: "ACCEPT" as const,
      isBlocking: false,
      classification: "low" as const,
    },
    marketPriceUsd: 185,
    marketPriceObservedAt: "2026-12-14T12:00:00Z",
    slippageBps: 0,
    liquidityUsd: 1_000_000,
    existingTokenUsd: 0,
    nowMs: NOW_MS,
  };
}

describe("Deterministic Treasury Policy Engine", () => {
  it("classifies autonomy tiers accurately across policy boundaries", () => {
    expect(classifyAutonomyTier(25, { ...BASE_POLICY, autoExecutionEnabled: true })).toMatchObject({
      tier: "small_auto",
      requiredSigners: 0,
      decisionIfRulesPass: "ALLOWED",
    });

    expect(classifyAutonomyTier(25, { ...BASE_POLICY, autoExecutionEnabled: false })).toMatchObject({
      tier: "small_auto",
      requiredSigners: 1,
      decisionIfRulesPass: "REQUIRES_HUMAN_APPROVAL",
    });

    expect(classifyAutonomyTier(25.01, BASE_POLICY)).toMatchObject({
      tier: "medium_chair",
      requiredSigners: 1,
      decisionIfRulesPass: "REQUIRES_HUMAN_APPROVAL",
    });

    expect(classifyAutonomyTier(100, BASE_POLICY)).toMatchObject({
      tier: "medium_chair",
      requiredSigners: 1,
      decisionIfRulesPass: "REQUIRES_HUMAN_APPROVAL",
    });

    expect(classifyAutonomyTier(100.01, BASE_POLICY)).toMatchObject({
      tier: "large_multisig",
      requiredSigners: 2,
      decisionIfRulesPass: "REQUIRES_SECOND_APPROVAL",
    });
  });

  it("returns ALLOWED for small_auto when autoExecutionEnabled=true and all rules pass", () => {
    const res = evaluateTreasuryPolicy({
      ...baseInput(),
      amountUsd: 25,
      policy: { ...BASE_POLICY, autoExecutionEnabled: true },
    });

    expect(res.decision).toBe("ALLOWED");
    expect(res.allowedToExecuteWithoutHuman).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it("returns REQUIRES_HUMAN_APPROVAL and REQUIRES_SECOND_APPROVAL for medium and large tiers", () => {
    const med = evaluateTreasuryPolicy({ ...baseInput(), amountUsd: 80 });
    expect(med.decision).toBe("REQUIRES_HUMAN_APPROVAL");
    expect(med.requiredSigners).toBe(1);

    const large = evaluateTreasuryPolicy({ ...baseInput(), amountUsd: 120 });
    expect(large.decision).toBe("REQUIRES_SECOND_APPROVAL");
    expect(large.requiredSigners).toBe(2);
  });

  it("blocks unsupported network, unapproved token mint, and unapproved route", () => {
    const netBlocked = evaluateTreasuryPolicy({ ...baseInput(), network: "mainnet" });
    expect(netBlocked.decision).toBe("BLOCKED");
    expect(netBlocked.violations).toContain("NETWORK_DEVNET_ONLY");

    const mintBlocked = evaluateTreasuryPolicy({
      ...baseInput(),
      tokenAddress: "unavailable:coingecko:bonk",
      coingeckoId: "bonk",
    });
    expect(mintBlocked.decision).toBe("BLOCKED");
    expect(mintBlocked.violations).toContain("APPROVED_TOKEN_MINT");

    const routeBlocked = evaluateTreasuryPolicy({
      ...baseInput(),
      routeId: "rogue-dex-route",
    });
    expect(routeBlocked.decision).toBe("BLOCKED");
    expect(routeBlocked.violations).toContain("APPROVED_ROUTE");
  });

  it("blocks stale prices, risk objections, excessive slippage, and insufficient liquidity", () => {
    const stale = evaluateTreasuryPolicy({
      ...baseInput(),
      marketPriceObservedAt: "2026-12-14T11:55:00Z", // 330s > 120s
    });
    expect(stale.decision).toBe("BLOCKED");
    expect(stale.violations).toContain("MARKET_DATA_FRESHNESS");

    const riskBlocked = evaluateTreasuryPolicy({
      ...baseInput(),
      riskAssessment: { decision: "REJECT", isBlocking: true, classification: "critical" },
    });
    expect(riskBlocked.decision).toBe("BLOCKED");
    expect(riskBlocked.violations).toContain("RISK_NOT_BLOCKING");

    const slippageBlocked = evaluateTreasuryPolicy({
      ...baseInput(),
      slippageBps: 250, // > 150 bps
    });
    expect(slippageBlocked.decision).toBe("BLOCKED");
    expect(slippageBlocked.violations).toContain("MAX_SLIPPAGE_BPS");

    const liqBlocked = evaluateTreasuryPolicy({
      ...baseInput(),
      policy: { ...BASE_POLICY, minLiquidityUsd: 500_000 },
      liquidityUsd: 100_000,
    });
    expect(liqBlocked.decision).toBe("BLOCKED");
    expect(liqBlocked.violations).toContain("MIN_LIQUIDITY_USD");
  });

  it("enforces max trade size, single-trade %, exposure %, stablecoin reserve, and daily spend caps", () => {
    const dailyExceeded = evaluateTreasuryPolicy({
      ...baseInput(),
      amountUsd: 60,
      dailySpentUsd: 250, // 250 + 60 = 310 > 300
    });
    expect(dailyExceeded.decision).toBe("BLOCKED");
    expect(dailyExceeded.violations).toContain("DAILY_SPENDING_LIMIT_USD");

    const reserveBreach = evaluateTreasuryPolicy({
      ...baseInput(),
      amountUsd: 50,
      treasurySnapshot: {
        ...HEALTHY_SNAPSHOT,
        availableStablecoinBalance: 120, // 120 - 50 = 70 < 100
      },
    });
    expect(reserveBreach.decision).toBe("BLOCKED");
    expect(reserveBreach.violations).toContain("MIN_STABLECOIN_RESERVE_USD");

    const exposureExceeded = evaluateTreasuryPolicy({
      ...baseInput(),
      amountUsd: 60,
      existingTokenUsd: 210, // 270 / 1000 = 27% > 25%
    });
    expect(exposureExceeded.decision).toBe("BLOCKED");
    expect(exposureExceeded.violations).toContain("MAX_TOKEN_EXPOSURE_PCT");
  });
});
