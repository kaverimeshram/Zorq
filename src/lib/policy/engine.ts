import { PublicKey } from "@solana/web3.js";
import { evaluateFreshness } from "@/lib/market/coingecko";
import { classifyAutonomyTier } from "@/lib/policy/autonomy";
import type {
  PolicyEvaluationResult,
  PolicyRuleCheck,
  RiskAssessment,
  TreasuryPolicy,
  TreasurySnapshot,
} from "@/types/domain";

export interface PolicyEvaluationInput {
  amountUsd: number;
  network: string;
  tokenAddress: string;
  coingeckoId: string | null;
  routeId: string;
  policy: TreasuryPolicy;
  treasurySnapshot: TreasurySnapshot;
  dailySpentUsd: number;
  riskAssessment: Pick<RiskAssessment, "decision" | "isBlocking" | "classification"> | null;
  marketPriceUsd: number | null;
  marketPriceObservedAt: string | null;
  slippageBps?: number | null;
  liquidityUsd?: number | null;
  existingTokenUsd?: number;
  requireRiskAccept?: boolean;
  nowMs?: number;
}

function isValidSolanaMint(address: string): boolean {
  if (!address || address.startsWith("unavailable:")) return false;
  try {
    const pk = new PublicKey(address);
    return pk.toBase58() !== "11111111111111111111111111111111";
  } catch {
    return false;
  }
}

/**
 * Pure deterministic Treasury Policy & Authorization Engine.
 * Executes completely outside AI prompts and React UI.
 */
export function evaluateTreasuryPolicy(
  input: PolicyEvaluationInput
): PolicyEvaluationResult {
  const nowMs = input.nowMs ?? Date.now();
  const { policy, treasurySnapshot } = input;
  const rules: PolicyRuleCheck[] = [];

  const addRule = (
    rule: string,
    passed: boolean,
    actual: string,
    limit: string,
    message: string
  ) => {
    rules.push({ rule, passed, actual, limit, message });
  };

  // 1. Network Devnet enforcement
  const supportedNetworks = policy.supportedNetworks?.length
    ? policy.supportedNetworks
    : ["devnet"];
  const networkOk = input.network === "devnet" && supportedNetworks.includes("devnet");
  addRule(
    "NETWORK_DEVNET_ONLY",
    networkOk,
    input.network,
    supportedNetworks.join(", "),
    networkOk
      ? "Execution network matches Solana Devnet."
      : `Unsupported network "${input.network}"; only Devnet is permitted.`
  );

  // 2. Token mint & CoinGecko ID whitelist
  const validMint = isValidSolanaMint(input.tokenAddress);
  const tokenAllowed =
    validMint &&
    policy.approvedTokens.some(
      (t) =>
        Boolean(input.coingeckoId) &&
        t.coingeckoId === input.coingeckoId &&
        t.mint === input.tokenAddress
    );
  addRule(
    "APPROVED_TOKEN_MINT",
    tokenAllowed,
    `${input.coingeckoId ?? "none"} (${input.tokenAddress})`,
    policy.approvedTokens.map((t) => `${t.symbol}:${t.coingeckoId}`).join(", ") || "none",
    tokenAllowed
      ? "Token mint and CoinGecko ID match active policy whitelist."
      : `Token (${input.coingeckoId ?? "unknown"} / ${input.tokenAddress}) is unverified or not whitelisted in policy v${policy.version}.`
  );

  // 3. Approved execution route
  const routeAllowed =
    Boolean(input.routeId) && policy.approvedRoutes.includes(input.routeId);
  addRule(
    "APPROVED_ROUTE",
    routeAllowed,
    input.routeId || "none",
    policy.approvedRoutes.join(", ") || "none",
    routeAllowed
      ? `Route "${input.routeId}" is approved in policy v${policy.version}.`
      : `Route "${input.routeId}" is not in approvedRoutes.`
  );

  // 4. Risk Agent Gate
  const requireRisk = input.requireRiskAccept ?? true;
  const riskOk = !requireRisk
    ? input.riskAssessment?.isBlocking !== true
    : Boolean(
        input.riskAssessment &&
          !input.riskAssessment.isBlocking &&
          input.riskAssessment.decision === "ACCEPT" &&
          input.riskAssessment.classification !== "critical"
      );
  addRule(
    "RISK_NOT_BLOCKING",
    riskOk,
    input.riskAssessment
      ? `${input.riskAssessment.decision} (${input.riskAssessment.classification})`
      : "missing",
    requireRisk ? "ACCEPT & non-critical" : "non-blocking",
    riskOk
      ? "Risk assessment is non-blocking."
      : "Risk assessment is missing, blocking, critical, or requested more data."
  );

  // 5. Price & Freshness Check
  const priceFreshness =
    input.marketPriceUsd !== null &&
    input.marketPriceUsd > 0 &&
    input.marketPriceObservedAt
      ? evaluateFreshness(input.marketPriceObservedAt, policy.maxPriceAgeSeconds, nowMs)
      : "unavailable";
  const priceFresh = priceFreshness === "available";
  addRule(
    "MARKET_DATA_FRESHNESS",
    priceFresh,
    input.marketPriceObservedAt ? `${priceFreshness} (${input.marketPriceObservedAt})` : "unavailable",
    `<= ${policy.maxPriceAgeSeconds}s`,
    priceFresh
      ? "Market price reference is available and within max age."
      : `Market reference price is ${priceFreshness} (max ${policy.maxPriceAgeSeconds}s).`
  );

  // 6. Maximum Trade Size USD
  const tradeSizeOk = input.amountUsd > 0 && input.amountUsd <= policy.maxTradeSizeUsd;
  addRule(
    "MAX_TRADE_SIZE_USD",
    tradeSizeOk,
    `$${input.amountUsd.toFixed(2)}`,
    `<= $${policy.maxTradeSizeUsd.toFixed(2)}`,
    tradeSizeOk
      ? `Trade size $${input.amountUsd.toFixed(2)} within maxTradeSizeUsd.`
      : `Trade size $${input.amountUsd.toFixed(2)} exceeds maxTradeSizeUsd $${policy.maxTradeSizeUsd.toFixed(2)}.`
  );

  // Compute live treasury USD & exposure percentage
  const knownTreasuryUsd =
    treasurySnapshot.multisigVault.totalUsd !== null ||
    treasurySnapshot.restrictedExecutionAccount.totalUsd !== null
      ? (treasurySnapshot.multisigVault.totalUsd ?? 0) +
        (treasurySnapshot.restrictedExecutionAccount.totalUsd ?? 0)
      : null;

  // 7. Max Single Trade % of Treasury
  if (knownTreasuryUsd === null || knownTreasuryUsd <= 0) {
    addRule(
      "MAX_SINGLE_TRADE_PCT",
      false,
      "unavailable",
      `<= ${policy.maxSingleTradePct}%`,
      "Live Devnet treasury USD valuation is unavailable or $0; cannot validate percentage size limit."
    );
  } else {
    const pctOfTreasury = (input.amountUsd / knownTreasuryUsd) * 100;
    const pctOk = pctOfTreasury <= policy.maxSingleTradePct;
    addRule(
      "MAX_SINGLE_TRADE_PCT",
      pctOk,
      `${pctOfTreasury.toFixed(2)}%`,
      `<= ${policy.maxSingleTradePct}%`,
      pctOk
        ? `Trade uses ${pctOfTreasury.toFixed(2)}% of known treasury USD.`
        : `Trade (${pctOfTreasury.toFixed(2)}%) exceeds maxSingleTradePct (${policy.maxSingleTradePct}%).`
    );
  }

  // 8. Max Post-Trade Asset Exposure %
  if (knownTreasuryUsd === null || knownTreasuryUsd <= 0) {
    addRule(
      "MAX_TOKEN_EXPOSURE_PCT",
      false,
      "unavailable",
      `<= ${policy.maxTokenExposurePct}%`,
      "Known treasury USD is unavailable or $0; cannot verify single-asset exposure cap."
    );
  } else {
    const postTradeAssetUsd = (input.existingTokenUsd ?? 0) + input.amountUsd;
    const exposurePct = (postTradeAssetUsd / knownTreasuryUsd) * 100;
    const expOk = exposurePct <= policy.maxTokenExposurePct;
    addRule(
      "MAX_TOKEN_EXPOSURE_PCT",
      expOk,
      `${exposurePct.toFixed(2)}%`,
      `<= ${policy.maxTokenExposurePct}%`,
      expOk
        ? `Post-trade token exposure (${exposurePct.toFixed(2)}%) within limit.`
        : `Post-trade token exposure (${exposurePct.toFixed(2)}%) exceeds maxTokenExposurePct (${policy.maxTokenExposurePct}%).`
    );
  }

  // 9. Minimum Stablecoin Reserve USD
  const stablecoin = treasurySnapshot.availableStablecoinBalance;
  if (stablecoin === null) {
    addRule(
      "MIN_STABLECOIN_RESERVE_USD",
      false,
      "unavailable",
      `>= $${policy.minStablecoinReserveUsd.toFixed(2)}`,
      "Live Devnet stablecoin balance is unavailable."
    );
  } else {
    const postTradeReserve = stablecoin - input.amountUsd;
    const reserveOk = postTradeReserve >= policy.minStablecoinReserveUsd;
    addRule(
      "MIN_STABLECOIN_RESERVE_USD",
      reserveOk,
      `$${postTradeReserve.toFixed(2)} post-trade`,
      `>= $${policy.minStablecoinReserveUsd.toFixed(2)}`,
      reserveOk
        ? `Post-trade stablecoin reserve ($${postTradeReserve.toFixed(2)}) satisfies buffer.`
        : `Post-trade reserve ($${postTradeReserve.toFixed(2)}) breaches minStablecoinReserveUsd ($${policy.minStablecoinReserveUsd.toFixed(2)}).`
    );
  }

  // 10. Daily Spending Limit USD
  const projectedDailySpend = input.dailySpentUsd + input.amountUsd;
  const dailyOk = projectedDailySpend <= policy.dailySpendingLimitUsd;
  addRule(
    "DAILY_SPENDING_LIMIT_USD",
    dailyOk,
    `$${projectedDailySpend.toFixed(2)} (spent $${input.dailySpentUsd.toFixed(2)})`,
    `<= $${policy.dailySpendingLimitUsd.toFixed(2)}`,
    dailyOk
      ? `Projected UTC daily spend ($${projectedDailySpend.toFixed(2)}) within limit.`
      : `Projected UTC daily spend ($${projectedDailySpend.toFixed(2)}) exceeds dailySpendingLimitUsd ($${policy.dailySpendingLimitUsd.toFixed(2)}).`
  );

  // 11. Slippage & Minimum Liquidity Checks
  if (input.slippageBps !== undefined && input.slippageBps !== null) {
    const slippageOk = input.slippageBps <= policy.maxSlippageBps;
    addRule(
      "MAX_SLIPPAGE_BPS",
      slippageOk,
      `${input.slippageBps} bps`,
      `<= ${policy.maxSlippageBps} bps`,
      slippageOk
        ? `Expected slippage (${input.slippageBps} bps) within limit.`
        : `Expected slippage (${input.slippageBps} bps) exceeds maxSlippageBps (${policy.maxSlippageBps} bps).`
    );
  } else {
    addRule(
      "MAX_SLIPPAGE_BPS",
      true,
      "unavailable (spot-only route)",
      `<= ${policy.maxSlippageBps} bps`,
      "No AMM pool quote provided; slippage gate checked again on tx quote verification."
    );
  }

  if (policy.minLiquidityUsd > 0) {
    const liqOk =
      input.liquidityUsd !== undefined &&
      input.liquidityUsd !== null &&
      input.liquidityUsd >= policy.minLiquidityUsd;
    addRule(
      "MIN_LIQUIDITY_USD",
      liqOk,
      input.liquidityUsd !== undefined && input.liquidityUsd !== null
        ? `$${input.liquidityUsd.toLocaleString("en-US")}`
        : "unavailable",
      `>= $${policy.minLiquidityUsd.toLocaleString("en-US")}`,
      liqOk
        ? "Verified market liquidity meets minimum policy threshold."
        : `Verified liquidity missing or below $${policy.minLiquidityUsd.toLocaleString("en-US")}.`
    );
  }

  const failed = rules.filter((r) => !r.passed);
  const violations = failed.map((r) => r.rule);
  const autonomy = classifyAutonomyTier(input.amountUsd, policy);

  if (violations.length > 0) {
    return {
      decision: "BLOCKED",
      allowedToExecuteWithoutHuman: false,
      tier: autonomy.tier,
      requiredSigners: autonomy.requiredSigners,
      policyVersion: policy.version,
      violations,
      rules,
      evaluatedAt: new Date(nowMs).toISOString(),
    };
  }

  return {
    decision: autonomy.decisionIfRulesPass,
    allowedToExecuteWithoutHuman: autonomy.decisionIfRulesPass === "ALLOWED",
    tier: autonomy.tier,
    requiredSigners: autonomy.requiredSigners,
    policyVersion: policy.version,
    violations: [],
    rules,
    evaluatedAt: new Date(nowMs).toISOString(),
  };
}
