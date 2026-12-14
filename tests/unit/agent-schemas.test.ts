import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  AgentOutputValidationError,
  generateValidatedJsonWithRepair,
} from "@/lib/agents/llm";
import {
  AnalystOutputSchema,
  RiskOutputSchema,
  ScoutOutputSchema,
  TreasurerOutputSchema,
  verifyCitedClaimsAgainstEvidence,
} from "@/lib/schemas/agents";
import type { EvidenceSnapshot } from "@/types/domain";
import { z } from "zod";

describe("Agent output Zod validation & evidence integrity", () => {
  it("validates well-formed Scout, Analyst, Risk, and Treasurer schemas", () => {
    const snapId = randomUUID();
    const now = "2026-12-14T12:00:00Z";

    expect(
      ScoutOutputSchema.safeParse({
        candidates: [
          {
            coingeckoId: "solana",
            tokenAddress: "So11111111111111111111111111111111111111112",
            tokenSymbol: "SOL",
            tokenName: "Solana",
            network: "devnet",
            signalType: "TRENDING_MOMENTUM",
            suggestedAmountUsd: 20,
            marketMetrics: {
              priceUsd: 185,
              marketCapUsd: 88_000_000_000,
              volume24hUsd: 4_000_000_000,
              priceChange24hPct: 5.2,
              liquidityUsd: null,
            },
            discoveryReason: "Strong 24h momentum and high turnover in CoinGecko Solana feed.",
            initialOpportunityScore: 78,
            dataSource: "coingecko",
            endpointRef: "/api/v3/coins/markets",
            observedAt: now,
            dataStatus: "available",
          },
        ],
      }).success
    ).toBe(true);

    expect(
      AnalystOutputSchema.safeParse({
        recommendation: "approve",
        confidence: 0.72,
        thesisSummary:
          "Solana shows strong liquidity on global venues, though Devnet AMM depth and security audit remain unavailable.",
        priceAndVolumeAnalysis: "24h volume is $4.0B on rising momentum over 30d.",
        liquidityAssessment: "Median CEX ticker spread is 12 bps across active venues.",
        holderConcentrationStatus: "unavailable",
        holderConcentrationNotes: "Devnet holder concentration unavailable.",
        securityInfoStatus: "unavailable",
        securitySignals: ["No smart contract security verification available from CoinGecko."],
        unavailableDataFields: ["holder_concentration_pct"],
        citedClaims: [
          {
            claim: "Spot price observed at $185 USD on CoinGecko.",
            evidenceSnapshotId: snapId,
            value: 185,
            unit: "USD",
            source: "coingecko",
            endpointRef: "/api/v3/coins/solana",
            observedAt: now,
            dataStatus: "available",
          },
          {
            claim: "Holder concentration is currently unavailable on Devnet RPC.",
            evidenceSnapshotId: snapId,
            value: null,
            unit: "pct",
            source: "solana_devnet_rpc",
            endpointRef: "getTokenLargestAccounts",
            observedAt: now,
            dataStatus: "unavailable",
          },
        ],
      }).success
    ).toBe(true);

    expect(
      RiskOutputSchema.safeParse({
        decision: "REQUEST_MORE_DATA",
        riskScore: 52,
        classification: "medium",
        recommendation: "needs_more_research",
        confidence: 0.8,
        objections: [
          {
            title: "Devnet Exit Depth Missing",
            severity: "medium",
            rationale: "No live Devnet pool depth verified for exit modeling.",
            evidenceSnapshotId: snapId,
          },
        ],
        policyViolations: [],
        reasonsToReject: [],
        reconsiderationConditions: ["Verify Devnet reserve balance before sizing."],
        missingOrUnreliableEvidence: ["holder_concentration_pct"],
        disagreementWithAnalyst: "Risk requires Devnet reserve and liquidity verification before acceptance.",
        citedClaims: [
          {
            claim: "Spot price verified at $185 USD.",
            evidenceSnapshotId: snapId,
            value: 185,
            unit: "USD",
            source: "coingecko",
            endpointRef: "/api/v3/coins/solana",
            observedAt: now,
            dataStatus: "available",
          },
        ],
      }).success
    ).toBe(true);

    expect(
      TreasurerOutputSchema.safeParse({
        recommendation: "ready_to_execute",
        confidence: 0.82,
        proposedAllocationUsd: 20,
        estimatedTradeSizeUsd: 20,
        estimatedTokenQuantity: 0.1081,
        marketReferencePriceUsd: 185,
        marketPriceObservedAt: now,
        swapQuoteStatus: "unavailable",
        quoteSource: "coingecko_spot_only",
        routeId: "devnet-test-escrow",
        expectedSlippageBps: null,
        slippageWithinPolicy: null,
        executionAssumptions: [
          "Milestone 2 preparation only; no on-chain transaction submitted.",
          "Swap quote unavailable; estimated token count uses CoinGecko spot.",
        ],
        checksSummary: [
          "Spot price fresh",
          "Trade within policy cap",
          "No M2 execution performed",
        ],
        blockingReason: null,
        executionStatusNote: "PREPARATION_ONLY_NO_M2_EXECUTION",
      }).success
    ).toBe(true);
  });

  it("rejects hallucinated evidenceSnapshotIds and numeric values for unavailable snapshots", () => {
    const availId = randomUUID();
    const unavailId = randomUUID();
    const unknownId = randomUUID();
    const now = "2026-12-14T12:00:00Z";

    const snapshots: EvidenceSnapshot[] = [
      {
        id: availId,
        proposalId: randomUUID(),
        opportunityId: null,
        agentType: "analyst",
        metricName: "spot_price_usd",
        metricValue: 100,
        metricUnit: "USD",
        dataStatus: "available",
        source: "coingecko",
        endpointRef: "/api/v3/coins/solana",
        rawPayload: {},
        observedAt: now,
        createdAt: now,
      },
      {
        id: unavailId,
        proposalId: randomUUID(),
        opportunityId: null,
        agentType: "analyst",
        metricName: "holder_concentration",
        metricValue: null,
        metricUnit: "pct",
        dataStatus: "unavailable",
        source: "solana_devnet_rpc",
        endpointRef: "getTokenLargestAccounts",
        rawPayload: {},
        observedAt: now,
        createdAt: now,
      },
    ];

    const bad = verifyCitedClaimsAgainstEvidence(
      [
        {
          claim: "Fabricated snapshot ID citation.",
          evidenceSnapshotId: unknownId,
          value: 100,
          unit: "USD",
          source: "coingecko",
          endpointRef: "/api/v3/coins/solana",
          observedAt: now,
          dataStatus: "available",
        },
        {
          claim: "Claimed numeric value on unavailable holder snapshot.",
          evidenceSnapshotId: unavailId,
          value: 12.5,
          unit: "pct",
          source: "solana_devnet_rpc",
          endpointRef: "getTokenLargestAccounts",
          observedAt: now,
          dataStatus: "available",
        },
      ],
      snapshots
    );

    expect(bad.valid).toBe(false);
    expect(bad.errors).toHaveLength(3);
  });

  it("repairs invalid LLM JSON once and fails closed if second attempt stays invalid", async () => {
    const schema = z.object({ score: z.number().min(0).max(100) });

    // Succeeds on repair attempt 2
    const repairingInvoker = vi
      .fn()
      .mockResolvedValueOnce('{"score": 999}')
      .mockResolvedValueOnce('{"score": 75}');

    const ok = await generateValidatedJsonWithRepair({
      request: {
        role: "analyst",
        systemPrompt: "sys",
        userPrompt: "usr",
        schema,
      },
      deterministicBuilder: () => ({ score: 50 }),
      customInvoker: repairingInvoker,
    });
    expect(ok.data.score).toBe(75);
    expect(ok.attempts).toBe(2);

    // Fails closed after 2 invalid outputs
    const failingInvoker = vi.fn().mockResolvedValue("not valid json at all");
    await expect(
      generateValidatedJsonWithRepair({
        request: {
          role: "risk",
          systemPrompt: "sys",
          userPrompt: "usr",
          schema,
        },
        deterministicBuilder: () => ({ score: 50 }),
        customInvoker: failingInvoker,
      })
    ).rejects.toBeInstanceOf(AgentOutputValidationError);
    expect(failingInvoker).toHaveBeenCalledTimes(2);
  });
});
