import {
  generateValidatedJsonWithRepair,
  type LlmTokenUsage,
  type StructuredModelInvoker,
} from "@/lib/agents/llm";
import { insertAgentReport, upsertRiskAssessment } from "@/lib/db/intelligence-repo";
import { DEFAULT_ANALYST_MAX_AGE_SECONDS, evaluateFreshness } from "@/lib/market/coingecko";
import { holderConcentrationVerdict, largeShareOfLiquidity } from "@/lib/market/onchain";
import {
  RiskOutputSchema,
  verifyCitedClaimsAgainstEvidence,
  type CitedClaim,
  type RiskOutput,
} from "@/lib/schemas/agents";
import type {
  AgentReport,
  EvidenceSnapshot,
  ProposalRecord,
  RiskAssessment,
  RiskObjection,
  TreasuryPolicy,
  TreasurySnapshot,
} from "@/types/domain";

export interface RiskEvaluationResult {
  output: RiskOutput;
  report: AgentReport;
  assessment: RiskAssessment;
  modelId: string;
  provider: string;
  latencyMs: number;
  tokenUsage: LlmTokenUsage;
}

function decisionToRecommendation(
  decision: RiskOutput["decision"]
): RiskOutput["recommendation"] {
  if (decision === "ACCEPT") return "approve";
  if (decision === "REJECT") return "reject";
  return "needs_more_research";
}

export async function runRiskAgent(params: {
  proposal: ProposalRecord;
  policy: TreasuryPolicy;
  evidenceSnapshots: EvidenceSnapshot[];
  treasurySnapshot: TreasurySnapshot;
  analystSummaryClaims: CitedClaim[];
  analystThesisOnly: string;
  nowMs?: number;
  customInvoker?: StructuredModelInvoker;
}): Promise<RiskEvaluationResult> {
  const nowMs = params.nowMs ?? Date.now();
  const byMetric = new Map(params.evidenceSnapshots.map((s) => [s.metricName, s]));

  const priceSnap = byMetric.get("spot_price_usd");
  const volSnap = byMetric.get("volume_24h_usd");
  const spreadSnap = byMetric.get("avg_ticker_spread_bps");
  const ddSnap = byMetric.get("historical_30d_max_drawdown_pct");
  const holderSnap = byMetric.get("devnet_top5_holder_concentration_pct");
  const onchainHolderSnap = byMetric.get("onchain_top10_holder_pct");
  const liquiditySnap = byMetric.get("onchain_liquidity_usd");
  const securitySnap = byMetric.get("onchain_token_security");

  const deterministicObjections: RiskObjection[] = [];
  const policyViolations: string[] = [];
  const reasonsToReject: string[] = [];
  const reconsiderationConditions: string[] = [];
  const missingOrUnreliableEvidence: string[] = [];

  let riskScore = 22;

  // 1. Price & freshness check
  const priceFreshness = priceSnap
    ? evaluateFreshness(priceSnap.observedAt, DEFAULT_ANALYST_MAX_AGE_SECONDS, nowMs)
    : "unavailable";

  if (!priceSnap || priceSnap.dataStatus !== "available" || priceSnap.metricValue === null) {
    riskScore += 45;
    missingOrUnreliableEvidence.push("spot_price_usd (CoinGecko spot price unavailable)");
    reasonsToReject.push("Cannot price or size position without verified CoinGecko spot price.");
    deterministicObjections.push({
      title: "Spot Market Price Unavailable",
      severity: "critical",
      rationale:
        "CoinGecko did not provide a valid current USD price snapshot. Proceeding without market pricing violates evidence grounding rules.",
      evidenceSnapshotId: priceSnap?.id ?? null,
    });
  } else if (priceFreshness === "stale") {
    riskScore += 30;
    missingOrUnreliableEvidence.push(
      `spot_price_usd is stale (observedAt ${priceSnap.observedAt})`
    );
    reconsiderationConditions.push("Refresh CoinGecko market data so price age is within policy window.");
    deterministicObjections.push({
      title: "Stale Price Evidence",
      severity: "high",
      rationale: `Observed spot price timestamp (${priceSnap.observedAt}) exceeds the ${DEFAULT_ANALYST_MAX_AGE_SECONDS}s freshness threshold.`,
      evidenceSnapshotId: priceSnap.id,
    });
  }

  // 2. Policy limits: max trade size, reserve, exposure, token whitelist
  if (params.proposal.proposedAmountUsd > params.policy.maxTradeSizeUsd) {
    riskScore += 35;
    const msg = `Proposed allocation ($${params.proposal.proposedAmountUsd.toFixed(
      2
    )}) exceeds policy maxTradeSizeUsd ($${params.policy.maxTradeSizeUsd.toFixed(2)}).`;
    policyViolations.push("MAX_TRADE_SIZE_EXCEEDED");
    reasonsToReject.push(msg);
    reconsiderationConditions.push(
      `Reduce proposal allocation to <= $${params.policy.maxTradeSizeUsd.toFixed(2)} or update treasury policy.`
    );
    deterministicObjections.push({
      title: "Trade Size Breaches Policy Cap",
      severity: "critical",
      rationale: msg,
      evidenceSnapshotId: priceSnap?.id ?? null,
    });
  }

  const stableBalance = params.treasurySnapshot.availableStablecoinBalance;
  const multisigTotalUsd = params.treasurySnapshot.multisigVault.totalUsd;
  const restrictedTotalUsd = params.treasurySnapshot.restrictedExecutionAccount.totalUsd;
  const knownTreasuryUsd =
    multisigTotalUsd !== null || restrictedTotalUsd !== null
      ? (multisigTotalUsd ?? 0) + (restrictedTotalUsd ?? 0)
      : null;

  if (stableBalance === null || knownTreasuryUsd === null) {
    riskScore += 18;
    missingOrUnreliableEvidence.push(
      "Solana Devnet treasury stablecoin reserve and total USD valuation unavailable (vaults unconfigured or RPC unreachable)."
    );
    reconsiderationConditions.push(
      "Verify live Devnet multisig vault stablecoin reserves before final authorization."
    );
    deterministicObjections.push({
      title: "Live Treasury Reserve Unverified",
      severity: "medium",
      rationale:
        "Committee Devnet vault stablecoin balances returned unavailable; post-trade reserve and portfolio concentration percentages cannot be verified live.",
      evidenceSnapshotId: null,
    });
  } else {
    const postTradeReserve = stableBalance - params.proposal.proposedAmountUsd;
    if (postTradeReserve < params.policy.minStablecoinReserveUsd) {
      riskScore += 35;
      const msg = `Post-trade stablecoin reserve ($${postTradeReserve.toFixed(
        2
      )}) would fall below minStablecoinReserveUsd ($${params.policy.minStablecoinReserveUsd.toFixed(
        2
      )}).`;
      policyViolations.push("MIN_STABLECOIN_RESERVE_BREACHED");
      reasonsToReject.push(msg);
      reconsiderationConditions.push(
        `Fund treasury with additional Devnet test USDC or shrink trade below $${Math.max(
          0,
          stableBalance - params.policy.minStablecoinReserveUsd
        ).toFixed(2)}.`
      );
      deterministicObjections.push({
        title: "Stablecoin Reserve Buffer Breach",
        severity: "critical",
        rationale: msg,
        evidenceSnapshotId: null,
      });
    }

    if (knownTreasuryUsd > 0) {
      const exposurePct = (params.proposal.proposedAmountUsd / knownTreasuryUsd) * 100;
      if (exposurePct > params.policy.maxTokenExposurePct) {
        riskScore += 28;
        const msg = `Proposed trade represents ${exposurePct.toFixed(
          2
        )}% of known treasury USD ($${knownTreasuryUsd.toFixed(2)}), exceeding maxTokenExposurePct (${
          params.policy.maxTokenExposurePct
        }%).`;
        policyViolations.push("MAX_TOKEN_EXPOSURE_EXCEEDED");
        reasonsToReject.push(msg);
        reconsiderationConditions.push(
          `Cap trade at <= $${((knownTreasuryUsd * params.policy.maxTokenExposurePct) / 100).toFixed(2)}.`
        );
        deterministicObjections.push({
          title: "Single-Asset Exposure Exceeds Limit",
          severity: "high",
          rationale: msg,
          evidenceSnapshotId: null,
        });
      }
    }
  }

  const hasVerifiedMint = !params.proposal.tokenAddress.startsWith("unavailable:");
  const isTokenApproved =
    hasVerifiedMint &&
    params.policy.approvedTokens.some(
      (t) =>
        Boolean(params.proposal.coingeckoId) &&
        t.coingeckoId === params.proposal.coingeckoId &&
        t.mint === params.proposal.tokenAddress
    );
  if (!isTokenApproved) {
    riskScore += 25;
    policyViolations.push("UNAPPROVED_TOKEN");
    reasonsToReject.push(
      `Token ${params.proposal.tokenSymbol} is not in active treasury_policies.approvedTokens.`
    );
    reconsiderationConditions.push("Obtain Human Chair policy update approving this token mint/CoinGecko ID.");
    deterministicObjections.push({
      title: "Token Not on Approved Policy Whitelist",
      severity: "high",
      rationale: `${params.proposal.tokenSymbol} (${params.proposal.tokenAddress}) is absent from active policy v${params.policy.version} approvedTokens.`,
      evidenceSnapshotId: null,
    });
  }

  // 3. Volatility / Drawdown challenge
  if (!ddSnap || ddSnap.dataStatus !== "available" || ddSnap.metricValue === null) {
    riskScore += 16;
    missingOrUnreliableEvidence.push("historical_30d_max_drawdown_pct unavailable");
    reconsiderationConditions.push("Retrieve 30d CoinGecko historical market chart before sizing.");
    deterministicObjections.push({
      title: "Missing Historical Drawdown Series",
      severity: "medium",
      rationale:
        "30-day market chart data is unavailable; downside tail behavior and drawdown cannot be stress-tested.",
      evidenceSnapshotId: ddSnap?.id ?? null,
    });
  } else if (ddSnap.metricValue > 40) {
    riskScore += 24;
    reasonsToReject.push(
      `Severe 30d drawdown (${ddSnap.metricValue}%) exceeds institutional drawdown tolerance.`
    );
    deterministicObjections.push({
      title: "Excessive 30-Day Drawdown Risk",
      severity: "high",
      rationale: `Historical 30-day drawdown of ${ddSnap.metricValue}% indicates acute downside volatility for treasury capital.`,
      evidenceSnapshotId: ddSnap.id,
    });
  } else if (ddSnap.metricValue > 20) {
    riskScore += 12;
    deterministicObjections.push({
      title: "Elevated Historical Drawdown",
      severity: "medium",
      rationale: `30-day drawdown reached ${ddSnap.metricValue}%, requiring conservative position sizing and tight slippage bounds.`,
      evidenceSnapshotId: ddSnap.id,
    });
  }

  // 4. Liquidity & Exit Risk
  if (!spreadSnap || spreadSnap.dataStatus !== "available" || spreadSnap.metricValue === null) {
    riskScore += 15;
    missingOrUnreliableEvidence.push("avg_ticker_spread_bps / DEX exit depth unavailable");
    reconsiderationConditions.push(
      "Verify live Devnet pool liquidity or orderbook depth before execution prep."
    );
    deterministicObjections.push({
      title: "Exit Liquidity Depth Unverified",
      severity: "medium",
      rationale:
        "CoinGecko did not expose usable non-stale ticker spread data; Devnet AMM exit depth remains unverified.",
      evidenceSnapshotId: spreadSnap?.id ?? null,
    });
  } else if (spreadSnap.metricValue > params.policy.maxSlippageBps) {
    riskScore += 22;
    policyViolations.push("EXPECTED_SPREAD_EXCEEDS_SLIPPAGE_CAP");
    reasonsToReject.push(
      `Average market spread (${spreadSnap.metricValue} bps) already exceeds policy maxSlippageBps (${params.policy.maxSlippageBps} bps).`
    );
    deterministicObjections.push({
      title: "Bid-Ask Spread Exceeds Max Slippage",
      severity: "high",
      rationale: `Observed median venue spread of ${spreadSnap.metricValue} bps leaves zero headroom under maxSlippageBps=${params.policy.maxSlippageBps}.`,
      evidenceSnapshotId: spreadSnap.id,
    });
  }

  // 5. Holder concentration: CoinGecko onchain (Solana mainnet) first, Devnet mint as fallback
  const onchainTop10 =
    onchainHolderSnap?.dataStatus === "available" ? onchainHolderSnap.metricValue : null;
  if (onchainHolderSnap && onchainTop10 !== null) {
    const concentration = holderConcentrationVerdict(onchainTop10);
    if (concentration === "block") {
      riskScore += 22;
      reasonsToReject.push(`Top 10 Solana holders control ${onchainTop10}% of token supply.`);
      deterministicObjections.push({
        title: "Extreme Holder Concentration",
        severity: "high",
        rationale: `CoinGecko onchain holder data shows the top 10 wallets hold ${onchainTop10}% of supply, creating whale exit risk.`,
        evidenceSnapshotId: onchainHolderSnap.id,
      });
    } else if (concentration === "caution") {
      riskScore += 8;
      deterministicObjections.push({
        title: "Elevated Holder Concentration",
        severity: "medium",
        rationale: `Top 10 wallets hold ${onchainTop10}% of supply per CoinGecko onchain data.`,
        evidenceSnapshotId: onchainHolderSnap.id,
      });
    }
  } else if (!holderSnap || holderSnap.dataStatus !== "available") {
    riskScore += 10;
    missingOrUnreliableEvidence.push(
      "Solana Devnet holder concentration unavailable (no verified Devnet mint supply)"
    );
    deterministicObjections.push({
      title: "Unverified On-Chain Holder Concentration",
      severity: "medium",
      rationale:
        "Top-holder concentration and mint authority distribution could not be verified on Solana Devnet RPC.",
      evidenceSnapshotId: holderSnap?.id ?? null,
    });
  } else if ((holderSnap.metricValue ?? 0) >= 60) {
    riskScore += 22;
    reasonsToReject.push(
      `Top-5 Devnet holders control ${holderSnap.metricValue}% of token supply.`
    );
    deterministicObjections.push({
      title: "Extreme Holder Concentration",
      severity: "high",
      rationale: `Top-5 accounts concentrate ${holderSnap.metricValue}% of supply, creating whale exit risk.`,
      evidenceSnapshotId: holderSnap.id,
    });
  }

  // 6. Solana DEX liquidity (CoinGecko onchain)
  if (liquiditySnap?.dataStatus === "available" && liquiditySnap.metricValue !== null) {
    const liquidityUsd = liquiditySnap.metricValue;
    if (params.policy.minLiquidityUsd > 0 && liquidityUsd < params.policy.minLiquidityUsd) {
      riskScore += 25;
      policyViolations.push("ONCHAIN_LIQUIDITY_BELOW_POLICY");
      reasonsToReject.push(
        `Solana DEX liquidity ($${Math.round(liquidityUsd).toLocaleString("en-US")}) is below policy minLiquidityUsd ($${params.policy.minLiquidityUsd.toLocaleString("en-US")}).`
      );
      deterministicObjections.push({
        title: "DEX Liquidity Below Policy Floor",
        severity: "high",
        rationale: `CoinGecko onchain data reports $${Math.round(liquidityUsd).toLocaleString("en-US")} of total pool liquidity.`,
        evidenceSnapshotId: liquiditySnap.id,
      });
    } else if (largeShareOfLiquidity(params.proposal.proposedAmountUsd, liquidityUsd)) {
      const sharePct = Number(((params.proposal.proposedAmountUsd / liquidityUsd) * 100).toFixed(2));
      riskScore += 12;
      deterministicObjections.push({
        title: "Trade Is Large Relative To DEX Liquidity",
        severity: "medium",
        rationale: `The proposed trade equals ${sharePct}% of the token's Solana DEX liquidity; expect meaningful price impact.`,
        evidenceSnapshotId: liquiditySnap.id,
      });
    }
  }

  // 7. Token security flags (CoinGecko onchain token info)
  if (securitySnap?.dataStatus === "available") {
    const flags = securitySnap.rawPayload as Record<string, unknown>;
    if (flags.isHoneypot === "yes") {
      riskScore += 50;
      reasonsToReject.push("CoinGecko onchain data flags this token as a honeypot.");
      deterministicObjections.push({
        title: "Honeypot Token",
        severity: "critical",
        rationale: "Holders may be unable to sell; the committee must not acquire this token.",
        evidenceSnapshotId: securitySnap.id,
      });
    }
    for (const [key, label] of [
      ["mintAuthority", "Mint"],
      ["freezeAuthority", "Freeze"],
    ] as const) {
      if (flags[key] === "yes") {
        riskScore += 15;
        deterministicObjections.push({
          title: `${label} Authority Still Active`,
          severity: "high",
          rationale: `${label} authority is not revoked, so the issuer can ${label === "Mint" ? "inflate supply" : "freeze holder accounts"}.`,
          evidenceSnapshotId: securitySnap.id,
        });
      }
    }
  }

  // Always add at least one adversarial challenge if none triggered so Risk never blindly echoes Analyst
  if (deterministicObjections.length === 0) {
    deterministicObjections.push({
      title: "Devnet Execution Route & Exit Basis Risk",
      severity: "low",
      rationale:
        "Global CoinGecko price and CEX ticker volume do not equal live Solana Devnet AMM liquidity; Treasurer must treat swap quotes cautiously.",
      evidenceSnapshotId: volSnap?.id ?? priceSnap?.id ?? null,
    });
  }

  riskScore = Math.max(0, Math.min(100, Math.round(riskScore)));

  let decision: RiskOutput["decision"] = "ACCEPT";
  if (reasonsToReject.length > 0 || policyViolations.length > 0) {
    decision = "REJECT";
  } else if (
    priceFreshness === "stale" ||
    !ddSnap ||
    ddSnap.dataStatus !== "available" ||
    missingOrUnreliableEvidence.length >= 2
  ) {
    decision = "REQUEST_MORE_DATA";
  }

  let classification: RiskOutput["classification"] = "low";
  if (policyViolations.includes("MAX_TRADE_SIZE_EXCEEDED") || (decision === "REJECT" && riskScore >= 75)) {
    classification = "critical";
  } else if (decision === "REJECT" || riskScore >= 60) {
    classification = "high";
  } else if (riskScore >= 25 || decision === "REQUEST_MORE_DATA") {
    classification = "medium";
  }

  const citedClaims: CitedClaim[] = [];
  for (const snap of [priceSnap, ddSnap, spreadSnap, holderSnap, volSnap]) {
    if (!snap) continue;
    citedClaims.push({
      claim: `Risk checked ${snap.metricName}: status=${snap.dataStatus}, value=${
        snap.metricValue ?? "unavailable"
      } ${snap.metricUnit}.`,
      evidenceSnapshotId: snap.id,
      value: snap.metricValue,
      unit: snap.metricUnit,
      source: snap.source,
      endpointRef: snap.endpointRef,
      observedAt: snap.observedAt,
      dataStatus: snap.dataStatus,
    });
  }

  const deterministicRiskOutput: RiskOutput = {
    decision,
    riskScore,
    classification,
    recommendation: decisionToRecommendation(decision),
    confidence: 0.84,
    objections: deterministicObjections,
    policyViolations,
    reasonsToReject,
    reconsiderationConditions,
    missingOrUnreliableEvidence,
    disagreementWithAnalyst:
      decision === "REJECT"
        ? `Risk challenges Analyst's thesis (${params.analystThesisOnly.slice(
            0,
            100
          )}...): hard downside/policy failures (${
            policyViolations.join(", ") || reasonsToReject[0]
          }) make immediate capital deployment unacceptable.`
        : decision === "REQUEST_MORE_DATA"
          ? `Risk disagrees with treating Analyst's thesis as actionable yet: ${missingOrUnreliableEvidence.length} critical evidence gaps (${missingOrUnreliableEvidence
              .slice(0, 2)
              .join("; ")}) must be resolved before Treasurer sizing.`
          : `While Analyst notes favorable market signals, Risk challenges execution assumptions: ${deterministicObjections[0]?.title} and Devnet-vs-Mainnet liquidity divergence remain active constraints.`,
    citedClaims:
      citedClaims.length > 0
        ? citedClaims
        : params.analystSummaryClaims.slice(0, 1),
  };

  const generated = await generateValidatedJsonWithRepair<RiskOutput>({
    request: {
      role: "risk",
      systemPrompt:
        "You are Risk Agent, the independent adversarial challenger on an investment committee. Do NOT parrot or blindly agree with Analyst. Inspect raw evidence_snapshots, treasury balances, and policy limits directly. Flag missing/stale evidence, volatility, exit liquidity, concentration, and policy breaches. Choose decision among ACCEPT, REJECT, or REQUEST_MORE_DATA. Return ONLY valid JSON matching RiskOutputSchema.",
      userPrompt: JSON.stringify({
        proposal: {
          id: params.proposal.id,
          symbol: params.proposal.tokenSymbol,
          proposedAmountUsd: params.proposal.proposedAmountUsd,
          tokenAddress: params.proposal.tokenAddress,
        },
        policyLimits: {
          version: params.policy.version,
          maxTradeSizeUsd: params.policy.maxTradeSizeUsd,
          maxTokenExposurePct: params.policy.maxTokenExposurePct,
          minStablecoinReserveUsd: params.policy.minStablecoinReserveUsd,
          maxSlippageBps: params.policy.maxSlippageBps,
          approvedTokens: params.policy.approvedTokens,
        },
        treasurySnapshot: {
          availableStablecoinBalance: params.treasurySnapshot.availableStablecoinBalance,
          multisigTotalUsd: params.treasurySnapshot.multisigVault.totalUsd,
          restrictedTotalUsd: params.treasurySnapshot.restrictedExecutionAccount.totalUsd,
        },
        rawEvidenceSnapshots: params.evidenceSnapshots.map((s) => ({
          id: s.id,
          metricName: s.metricName,
          metricValue: s.metricValue,
          metricUnit: s.metricUnit,
          dataStatus: s.dataStatus,
          observedAt: s.observedAt,
        })),
        analystFactualClaimsOnly: params.analystSummaryClaims,
        deterministicPreChecks: {
          policyViolations,
          missingOrUnreliableEvidence,
          reasonsToReject,
        },
      }),
      schema: RiskOutputSchema,
    },
    deterministicBuilder: () => deterministicRiskOutput,
    customInvoker: params.customInvoker,
  });

  // Fail-closed enforcement: an external LLM can tighten risk, never waive deterministic checks
  const SEVERITY_ORDER: Record<RiskOutput["classification"], number> = {
    low: 0,
    medium: 1,
    high: 2,
    critical: 3,
  };

  let effectiveDecision: RiskOutput["decision"] = generated.data.decision;
  if (decision === "REJECT" || policyViolations.length > 0 || reasonsToReject.length > 0) {
    effectiveDecision = "REJECT";
  } else if (decision === "REQUEST_MORE_DATA" && generated.data.decision === "ACCEPT") {
    effectiveDecision = "REQUEST_MORE_DATA";
  }

  const effectiveClassification =
    SEVERITY_ORDER[generated.data.classification] >= SEVERITY_ORDER[classification]
      ? generated.data.classification
      : classification;

  const objectionMap = new Map<string, RiskObjection>();
  for (const obj of [...deterministicObjections, ...generated.data.objections]) {
    if (!objectionMap.has(obj.title)) {
      objectionMap.set(obj.title, obj);
    }
  }

  const finalOutput: RiskOutput = {
    ...generated.data,
    riskScore: Math.max(generated.data.riskScore, riskScore),
    classification: effectiveClassification,
    decision: effectiveDecision,
    recommendation: decisionToRecommendation(effectiveDecision),
    objections: Array.from(objectionMap.values()),
    policyViolations: Array.from(
      new Set([...generated.data.policyViolations, ...policyViolations])
    ),
    reasonsToReject: Array.from(
      new Set([...generated.data.reasonsToReject, ...reasonsToReject])
    ),
    reconsiderationConditions: Array.from(
      new Set([...generated.data.reconsiderationConditions, ...reconsiderationConditions])
    ),
    missingOrUnreliableEvidence: Array.from(
      new Set([...generated.data.missingOrUnreliableEvidence, ...missingOrUnreliableEvidence])
    ),
  };

  if (finalOutput.citedClaims.length > 0) {
    const check = verifyCitedClaimsAgainstEvidence(
      finalOutput.citedClaims,
      params.evidenceSnapshots
    );
    if (!check.valid) {
      throw new Error(`Risk evidence citation verification failed: ${check.errors.join("; ")}`);
    }
  }

  const report = await insertAgentReport({
    proposalId: params.proposal.id,
    agentType: "risk",
    modelId: generated.modelId,
    recommendation: finalOutput.recommendation,
    confidence: finalOutput.confidence,
    summary: finalOutput.disagreementWithAnalyst,
    reasoning: finalOutput as unknown as Record<string, unknown>,
    evidenceIds: Array.from(
      new Set([
        ...finalOutput.citedClaims.map((c) => c.evidenceSnapshotId),
        ...finalOutput.objections
          .map((o) => o.evidenceSnapshotId)
          .filter((id): id is string => Boolean(id)),
      ])
    ),
  });

  const isBlocking =
    finalOutput.decision === "REJECT" ||
    finalOutput.classification === "critical" ||
    finalOutput.policyViolations.length > 0;

  const assessment = await upsertRiskAssessment({
    proposalId: params.proposal.id,
    agentReportId: report.id,
    riskScore: finalOutput.riskScore,
    classification: finalOutput.classification,
    decision: finalOutput.decision,
    objections: finalOutput.objections,
    policyViolations: finalOutput.policyViolations,
    reasonsToReject: finalOutput.reasonsToReject,
    reconsiderationConditions: finalOutput.reconsiderationConditions,
    isBlocking,
  });

  return {
    output: finalOutput,
    report,
    assessment,
    modelId: generated.modelId,
    provider: generated.provider,
    latencyMs: generated.latencyMs,
    tokenUsage: generated.tokenUsage,
  };
}
