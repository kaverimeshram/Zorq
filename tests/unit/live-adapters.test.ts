import { describe, expect, it, vi } from "vitest";
import { Keypair, type Connection } from "@solana/web3.js";
import { z } from "zod";
import { generateValidatedJsonWithRepair } from "@/lib/agents/llm";
import { inspectIntegrationReadiness } from "@/lib/config/startup-diagnostics";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { createPolicyVersion } from "@/lib/db/governance-repo";
import { createProposalRecord, insertAgentReport, upsertRiskAssessment, upsertTreasurerProposal, updateProposalStatus } from "@/lib/db/intelligence-repo";
import { resetPreviewStore } from "@/lib/db/preview-store";
import { CoinGeckoClient } from "@/lib/market/coingecko";
import * as solanaConnModule from "@/lib/solana/connection";
import { DEVNET_GENESIS_HASH } from "@/lib/solana/connection";
import { fetchDevnetAmmPoolQuote } from "@/lib/solana/dex-devnet";
import { fetchVerifiedExecutionQuote } from "@/lib/solana/quotes";
import { getSquadsCapabilities } from "@/lib/solana/squads";
import { executeProposalTransaction, prepareProposalTransaction, simulateProposalTransaction } from "@/lib/solana/execution-service";
import type { TreasuryPolicy } from "@/types/domain";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const TUSDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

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
  autoExecutionEnabled: true,
  approvedTokens: [],
  approvedRoutes: ["devnet-amm", "devnet-test-escrow"],
  supportedNetworks: ["devnet"],
  createdBy: "test",
  changeReason: "test",
  isActive: true,
  createdAt: "2026-12-14T12:00:00Z",
};

describe("Startup Diagnostics, Multi-Provider AI Telemetry, Devnet AMM & Squads Capabilities", () => {
  it("reports missing vs configured vs security-invariant invalid integrations without exposing secrets", () => {
    const kp = Keypair.generate();
    const secretArr = JSON.stringify(Array.from(kp.secretKey));
    const report = inspectIntegrationReadiness({
      NEXT_PUBLIC_SOLANA_NETWORK: "devnet",
      NEXT_PUBLIC_TREASURY_VAULT_ADDRESS: kp.publicKey.toBase58(),
      DEVNET_SMALL_EXECUTOR_SECRET: secretArr,
      OPENAI_API_KEY: "sk-fake-secret-never-printed",
    });

    expect(report.supabase.status).toBe("missing");
    expect(report.supabase.missingVars).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(report.ai.status).toBe("configured");
    expect(report.restrictedExecutor.status).toBe("invalid");
    expect(JSON.stringify(report)).not.toContain("sk-fake-secret-never-printed");
  });

  it("captures LLM tokenUsage/latencyMs and honors explicit secondary provider failover without stubbing", async () => {
    const prevEnv = { ...process.env };
    try {
      process.env.COMMITTEE_LLM_MODE = "auto";
      process.env.ALLOW_AI_PROVIDER_FALLBACK = "true";
      process.env.OPENAI_API_KEY = "sk-test-openai";
      process.env.ANTHROPIC_API_KEY = "sk-test-anthropic";

      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
        .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              content: [{ type: "text", text: JSON.stringify({ summary: "ok", score: 80 }) }],
              usage: { input_tokens: 120, output_tokens: 45 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );

      const res = await generateValidatedJsonWithRepair({
        request: {
          role: "analyst",
          systemPrompt: "JSON",
          userPrompt: "Analyze",
          schema: z.object({ summary: z.string(), score: z.number() }),
        },
        deterministicBuilder: () => ({ summary: "fallback-stub", score: 1 }),
      });

      expect(res.provider).toBe("anthropic");
      expect(res.usedFallback).toBe(false);
      expect(res.tokenUsage.totalTokens).toBe(165);
      expect(res.latencyMs).toBeGreaterThanOrEqual(0);
      fetchSpy.mockRestore();
    } finally {
      process.env = prevEnv;
    }
  });

  it("queries Devnet AMM pool API cleanly and marks missing pools unavailable without inventing quotes", async () => {
    const poolMockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            data: [
              {
                id: "RayDevPoolSOLUSDC111",
                mintA: { address: TUSDC_MINT, decimals: 6 },
                mintB: { address: SOL_MINT, decimals: 9 },
                mintAmountA: 500_000,
                mintAmountB: 2_500,
                tvl: 1_000_000,
                feeRate: 0.0025,
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const ammQuote = await fetchDevnetAmmPoolQuote({
      inputMint: TUSDC_MINT,
      outputMint: SOL_MINT,
      amountUsd: 100,
      marketReferencePriceUsd: 200,
      fetchImpl: poolMockFetch,
    });
    expect(ammQuote.available).toBe(true);
    expect(ammQuote.poolId).toBe("RayDevPoolSOLUSDC111");
    expect(ammQuote.quotePriceUsd).toBeGreaterThan(200);
    expect(ammQuote.priceImpactBps).toBeGreaterThanOrEqual(0);

    const nowMs = Date.now();
    const cg = new CoinGeckoClient({
      now: () => nowMs,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            solana: { usd: 200, last_updated_at: Math.floor((nowMs - 5000) / 1000) },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      ),
    });

    const emptyAmmFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { data: [] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const unavailableQuote = await fetchVerifiedExecutionQuote({
      coingeckoId: "solana",
      inputStablecoinMint: TUSDC_MINT,
      outputTokenMint: SOL_MINT,
      amountUsd: 20,
      policy: BASE_POLICY,
      coingecko: cg,
      preferredRouteId: "devnet-amm",
      dexFetchImpl: emptyAmmFetch,
      nowMs,
    });
    expect(unavailableQuote.quoteStatus).toBe("unavailable");
    expect(unavailableQuote.quotePriceUsd).toBeNull();
  });

  it("enforces Devnet genesis hash verification and rejects price drift above maxPriceDeviationBps", async () => {
    vi.restoreAllMocks();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    resetPreviewStore();

    const execKp = Keypair.generate();
    const vaultKp = Keypair.generate();
    process.env.DEVNET_SMALL_EXECUTOR_SECRET = JSON.stringify(Array.from(execKp.secretKey));
    process.env.NEXT_PUBLIC_TREASURY_VAULT_ADDRESS = vaultKp.publicKey.toBase58();
    process.env.NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS = execKp.publicKey.toBase58();

    const overview = await getCommitteeOverview();
    const policy = await createPolicyVersion({
      committeeId: overview.committee.id,
      createdBy: Keypair.generate().publicKey.toBase58(),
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
      autoExecutionEnabled: true,
      approvedTokens: overview.activePolicy.approvedTokens,
      approvedRoutes: ["devnet-test-escrow"],
      changeReason: "Test genesis & drift guard",
    });

    const nowMs = Date.now();
    const observedIso = new Date(nowMs - 5000).toISOString();
    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: policy.id,
      coingeckoId: "solana",
      tokenAddress: SOL_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 10,
      discoveryReason: "Price drift & genesis test",
      discoveryScore: 80,
    });

    const report = await insertAgentReport({
      proposalId: proposal.id,
      agentType: "risk",
      modelId: "test",
      recommendation: "approve",
      confidence: 0.9,
      summary: "ok",
      reasoning: {},
      evidenceIds: [],
    });
    await upsertRiskAssessment({
      proposalId: proposal.id,
      agentReportId: report.id,
      riskScore: 10,
      classification: "low",
      decision: "ACCEPT",
      objections: [],
      policyViolations: [],
      reasonsToReject: [],
      reconsiderationConditions: [],
      isBlocking: false,
    });
    await upsertTreasurerProposal({
      proposalId: proposal.id,
      committeeId: overview.committee.id,
      agentReportId: report.id,
      proposedAllocationUsd: 10,
      estimatedTradeSizeUsd: 10,
      estimatedTokenQuantity: 0.05,
      marketPriceUsd: 200,
      marketPriceObservedAt: observedIso,
      swapQuoteStatus: "available",
      quoteSource: "coingecko",
      routeId: "devnet-test-escrow",
      estimatedSlippageBps: 0,
      executionAssumptions: [],
      validationChecks: [],
      isBlocked: false,
      blockingReason: null,
    });
    await updateProposalStatus({
      proposalId: proposal.id,
      toStatus: "approved_auto",
      changedBy: "test",
      reason: "Ready",
    });

    vi.spyOn(solanaConnModule, "fetchTreasurySnapshot").mockResolvedValue({
      network: "devnet",
      multisigVault: {
        label: "Main",
        address: vaultKp.publicKey.toBase58(),
        configured: true,
        rpcStatus: "ok",
        solBalance: 1,
        tokens: [{ mint: TUSDC_MINT, symbol: "tUSDC", amount: 500, decimals: 6, usdValue: 500, priceStatus: "available" }],
        totalUsd: 500,
      },
      restrictedExecutionAccount: {
        label: "Restricted",
        address: execKp.publicKey.toBase58(),
        configured: true,
        rpcStatus: "ok",
        solBalance: 1,
        tokens: [],
        totalUsd: 0,
        enabled: true,
      },
      availableStablecoinBalance: 500,
      observedAt: observedIso,
    });

    const nonDevnetRpc = {
      getGenesisHash: vi.fn().mockResolvedValue("5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"),
    } as unknown as Connection;

    await expect(
      prepareProposalTransaction({
        proposalId: proposal.id,
        routeId: "devnet-test-escrow",
        network: "devnet",
        actor: execKp.publicKey.toBase58(),
        connection: nonDevnetRpc,
        nowMs,
      })
    ).rejects.toMatchObject({ status: 422, code: "ERR_POLICY_VIOLATION" });

    const devnetRpc = {
      getGenesisHash: vi.fn().mockResolvedValue(DEVNET_GENESIS_HASH),
      getAccountInfo: vi.fn().mockResolvedValue(null),
      getLatestBlockhash: vi.fn().mockResolvedValue({
        blockhash: "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N",
        lastValidBlockHeight: 500,
      }),
      simulateTransaction: vi.fn().mockResolvedValue({
        value: { err: null, logs: ["OK"], unitsConsumed: 300 },
      }),
    } as unknown as Connection;

    const cgPrepare = new CoinGeckoClient({
      now: () => nowMs,
      fetchImpl: vi.fn<typeof fetch>().mockImplementation(async () =>
        new Response(
          JSON.stringify({ solana: { usd: 200, last_updated_at: Math.floor((nowMs - 5000) / 1000) } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      ),
    });

    const prep = await prepareProposalTransaction({
      proposalId: proposal.id,
      routeId: "devnet-test-escrow",
      network: "devnet",
      actor: execKp.publicKey.toBase58(),
      connection: devnetRpc,
      coingecko: cgPrepare,
      nowMs,
    });

    await simulateProposalTransaction({
      proposalId: proposal.id,
      transactionId: prep.transaction.id,
      actor: execKp.publicKey.toBase58(),
      connection: devnetRpc,
    });

    // Simulate +5% spot move (> 200 bps maxPriceDeviationBps) -> execute MUST reject
    const cgDrifted = new CoinGeckoClient({
      now: () => nowMs,
      fetchImpl: vi.fn<typeof fetch>().mockImplementation(async () =>
        new Response(
          JSON.stringify({ solana: { usd: 210, last_updated_at: Math.floor((nowMs - 5000) / 1000) } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      ),
    });

    await expect(
      executeProposalTransaction({
        proposalId: proposal.id,
        transactionId: prep.transaction.id,
        actor: execKp.publicKey.toBase58(),
        connection: devnetRpc,
        coingecko: cgDrifted,
        nowMs,
      })
    ).rejects.toMatchObject({ status: 422, code: "ERR_STALE_MARKET_DATA" });

    const caps = await getSquadsCapabilities();
    expect(caps.pdaInspectionImplemented).toBe(true);
    expect(caps.sdkInstalled).toBe(true);
    expect(caps.vaultTxSdkReady).toBe(true);
  });
});
