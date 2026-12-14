import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, type Connection } from "@solana/web3.js";
import { NextResponse } from "next/server";
import { runDeliberationWorkflow } from "@/lib/agents/graph";
import { runScoutDiscovery } from "@/lib/agents/scout";
import { runTreasurerAgent } from "@/lib/agents/treasurer";
import { buildWalletAuthMessage, sha256BodyHex } from "@/lib/auth/wallet-auth";
import { addOrUpdateCommitteeMember } from "@/lib/db/governance-repo";
import { inspectSolanaTokenOnDevnet } from "@/lib/market/solana-token";
import { listAuditEvents, verifyAuditChain } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import {
  createProposalRecord,
  getCommitteeProposalBundle,
  updateProposalStatus,
} from "@/lib/db/intelligence-repo";
import { resetPreviewStore } from "@/lib/db/preview-store";
import { CoinGeckoClient } from "@/lib/market/coingecko";
import type { TreasurySnapshot } from "@/types/domain";
import { POST as createProposalRoute, GET as listProposalsRoute } from "@/app/api/proposals/route";
import { GET as proposalDetailRoute } from "@/app/api/proposals/[id]/route";
import { GET as proposalReportsRoute } from "@/app/api/proposals/[id]/reports/route";
import { GET as proposalEvidenceRoute } from "@/app/api/proposals/[id]/evidence/route";
import { POST as deliberateRoute } from "@/app/api/proposals/[id]/deliberate/route";
import { POST as workflowRoute } from "@/app/api/committee/workflow/route";

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function buildHealthyCoinGeckoFetch() {
  return vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/search/trending")) {
      return jsonResp({
        coins: [
          {
            item: {
              id: "solana",
              name: "Solana",
              symbol: "sol",
              market_cap_rank: 5,
              score: 0,
              data: { price: 185 },
            },
          },
        ],
      });
    }
    if (url.includes("/coins/markets")) {
      return jsonResp([
        {
          id: "solana",
          symbol: "sol",
          name: "Solana",
          current_price: 185,
          market_cap: 88_000_000_000,
          market_cap_rank: 5,
          total_volume: 4_200_000_000,
          price_change_percentage_24h: 6.4,
          last_updated: "2026-12-14T12:00:00Z",
        },
      ]);
    }
    if (url.includes("/market_chart")) {
      return jsonResp({
        prices: [
          [1, 165],
          [2, 170],
          [3, 175],
          [4, 180],
          [5, 185],
        ],
        market_caps: [[1, 80_000_000_000]],
        total_volumes: [
          [1, 3_000_000_000],
          [2, 3_200_000_000],
          [3, 3_400_000_000],
          [4, 3_600_000_000],
          [5, 4_200_000_000],
        ],
      });
    }
    if (url.includes("/coins/solana")) {
      return jsonResp({
        id: "solana",
        symbol: "sol",
        name: "Solana",
        platforms: { solana: "So11111111111111111111111111111111111111112" },
        market_data: {
          current_price: { usd: 185 },
          market_cap: { usd: 88_000_000_000 },
          total_volume: { usd: 4_200_000_000 },
          price_change_percentage_24h: 6.4,
          price_change_percentage_7d: 10.2,
          circulating_supply: 470_000_000,
        },
        tickers: [
          {
            base: "SOL",
            target: "USDT",
            bid_ask_spread_percentage: 0.05,
            converted_volume: { usd: 450_000_000 },
            is_anomaly: false,
            is_stale: false,
          },
        ],
        last_updated: "2026-12-14T12:00:00Z",
      });
    }
    if (url.includes("/simple/price")) {
      return jsonResp({
        solana: {
          usd: 185.2,
          usd_market_cap: 88_000_000_000,
          usd_24h_vol: 4_200_000_000,
          usd_24h_change: 6.4,
          last_updated_at: Math.floor(Date.parse("2026-12-14T12:00:00Z") / 1000),
        },
      });
    }
    return jsonResp({}, 404);
  });
}

const SOLANA_MINT = "So11111111111111111111111111111111111111112";

function buildMockSolanaConnection(top5SumUi = 150): Connection {
  return {
    getParsedAccountInfo: async () => ({
      context: { slot: 1 },
      value: {
        data: {
          parsed: {
            type: "mint",
            info: { decimals: 6, supply: "1000000000" }, // 1000 UI supply -> 15% concentration
          },
        },
      },
    }),
    getTokenLargestAccounts: async () => ({
      context: { slot: 1 },
      value: [{ uiAmount: null, uiAmountString: String(top5SumUi), amount: String(top5SumUi * 1e6) }],
    }),
  } as unknown as Connection;
}

const HEALTHY_TREASURY: TreasurySnapshot = {
  network: "devnet",
  multisigVault: {
    label: "Main",
    address: SOLANA_MINT,
    configured: true,
    rpcStatus: "ok",
    solBalance: 2.5,
    tokens: [
      {
        mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
        symbol: "tUSDC",
        amount: 500,
        decimals: 6,
        usdValue: 500,
        priceStatus: "available",
      },
    ],
    totalUsd: 500,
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
  availableStablecoinBalance: 500,
  observedAt: "2026-12-14T12:00:00Z",
};

describe("Milestone 2 Multi-Agent Workflow & Persistence", () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    resetPreviewStore();
  });

  it("inspects Devnet token holder concentration offline using uiAmountString fallback", async () => {
    const res = await inspectSolanaTokenOnDevnet({
      mintAddress: SOLANA_MINT,
      connection: buildMockSolanaConnection(150),
    });
    expect(res.dataStatus).toBe("available");
    expect(res.top5HolderConcentrationPct).toBe(15);
  });

  it("runs Scout -> Analyst -> Risk -> PolicyGate -> Treasurer and persists complete non-executing proposal bundle", async () => {
    const overview = await getCommitteeOverview();
    const fixedNow = Date.parse("2026-12-14T12:00:00Z");
    const coingecko = new CoinGeckoClient({
      fetchImpl: buildHealthyCoinGeckoFetch(),
      now: () => fixedNow,
      sleep: async () => undefined,
    });

    const scan = await runScoutDiscovery({
      committeeId: overview.committee.id,
      policy: overview.activePolicy,
      coingecko,
      maxCandidates: 3,
    });
    expect(scan.ok).toBe(true);
    const solOpp = scan.opportunities.find((o) => o.coingeckoId === "solana")!;

    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      opportunityId: solOpp.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 20,
      discoveryReason: solOpp.discoveryReason,
      discoveryScore: solOpp.discoveryScore,
    });

    const result = await runDeliberationWorkflow({
      proposal,
      policy: overview.activePolicy,
      treasurySnapshot: HEALTHY_TREASURY,
      coingecko,
      connection: buildMockSolanaConnection(150),
      nowMs: fixedNow,
    });

    expect(result.terminalStatus).toBe("awaiting_approval");
    expect(result.trace.map((t) => t.node)).toEqual(["analyst", "risk", "policy_gate", "treasurer"]);
    expect(result.bundle.agentReports.map((r) => r.agentType)).toEqual(["analyst", "risk", "treasurer"]);
    expect(result.bundle.riskAssessment?.decision).toBe("ACCEPT");
    expect(result.bundle.treasurerProposal?.swapQuoteStatus).toBe("unavailable");
    expect(result.bundle.transactions).toHaveLength(0);

    const committeeAuditEvents = await listAuditEvents({ committeeId: overview.committee.id });
    expect(committeeAuditEvents.length).toBeGreaterThanOrEqual(4);
    expect(verifyAuditChain(committeeAuditEvents)).toBe(true);
  });

  it("blocks oversize proposal in Risk Agent, skips Treasurer, and clears stale treasurer_proposals on re-deliberation", async () => {
    const overview = await getCommitteeOverview();
    const fixedNow = Date.parse("2026-12-14T12:00:00Z");
    const coingecko = new CoinGeckoClient({
      fetchImpl: buildHealthyCoinGeckoFetch(),
      now: () => fixedNow,
      sleep: async () => undefined,
    });

    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 20,
      discoveryReason: "Initial $20 proposal later bumped to oversize $250.",
      discoveryScore: 65,
    });

    const first = await runDeliberationWorkflow({
      proposal,
      policy: overview.activePolicy,
      treasurySnapshot: HEALTHY_TREASURY,
      coingecko,
      connection: buildMockSolanaConnection(150),
      nowMs: fixedNow,
    });
    expect(first.bundle.treasurerProposal).not.toBeNull();

    const second = await runDeliberationWorkflow({
      proposal: first.bundle.proposal,
      policy: overview.activePolicy,
      treasurySnapshot: HEALTHY_TREASURY,
      coingecko,
      connection: buildMockSolanaConnection(150),
      proposedAmountUsdOverride: 250,
      nowMs: fixedNow,
    });

    expect(second.terminalStatus).toBe("blocked_by_risk");
    expect(second.bundle.riskAssessment?.decision).toBe("REJECT");
    expect(second.bundle.riskAssessment?.policyViolations).toContain("MAX_TRADE_SIZE_EXCEEDED");
    // Stale treasurer proposal must be cleared when blocked
    expect(second.bundle.treasurerProposal).toBeNull();
  });

  it("overrides compliant LLM ACCEPT back to REQUEST_MORE_DATA when market history & treasury RPC are unavailable", async () => {
    const overview = await getCommitteeOverview();
    const fixedNow = Date.parse("2026-12-14T12:00:00Z");
    const partialFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/market_chart")) {
        return jsonResp({ error: "chart unavailable" }, 503);
      }
      return jsonResp({
        id: "solana",
        symbol: "sol",
        name: "Solana",
        platforms: { solana: SOLANA_MINT },
        market_data: {
          current_price: { usd: 185 },
          market_cap: { usd: 88_000_000_000 },
          total_volume: { usd: 4_200_000_000 },
        },
        tickers: [],
        last_updated: "2026-12-14T12:00:00Z",
      });
    });

    const coingecko = new CoinGeckoClient({
      fetchImpl: partialFetch,
      now: () => fixedNow,
      maxRetries: 0,
    });

    const unconfiguredTreasury: TreasurySnapshot = {
      ...HEALTHY_TREASURY,
      multisigVault: { ...HEALTHY_TREASURY.multisigVault, rpcStatus: "unconfigured", totalUsd: null },
      availableStablecoinBalance: null,
    };

    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 20,
      discoveryReason: "Missing historical chart and ticker depth triggers REQUEST_MORE_DATA.",
      discoveryScore: 55,
    });

    // Simulate external Risk LLM rubber-stamping "ACCEPT" despite missing evidence
    const customInvoker = vi.fn().mockImplementation(async ({ role, userPrompt }) => {
      const input = JSON.parse(userPrompt) as {
        evidenceSnapshots?: Array<{ id: string; metricName: string; metricValue: number | null; metricUnit: string; dataStatus: string; source: string; endpointRef: string; observedAt: string }>;
        rawEvidenceSnapshots?: Array<{ id: string; observedAt: string }>;
      };
      if (role === "analyst") {
        const snaps = input.evidenceSnapshots ?? [];
        const priceSnap = snaps.find((s) => s.metricName === "spot_price_usd")!;
        const mcapSnap = snaps.find((s) => s.metricName === "market_cap_usd")!;
        return JSON.stringify({
          recommendation: "approve",
          confidence: 0.75,
          thesisSummary: "LLM sees strong spot price momentum despite missing history.",
          priceAndVolumeAnalysis: "Spot price $185 with $4.2B 24h volume.",
          liquidityAssessment: "Liquidity data unavailable on CoinGecko.",
          holderConcentrationStatus: "available", // deliberate lie; must be pinned back to unavailable!
          holderConcentrationNotes: "Unverified.",
          securityInfoStatus: "available", // must be pinned to unavailable!
          securitySignals: [],
          unavailableDataFields: [],
          citedClaims: [
            {
              claim: "Spot price observed via CoinGecko detail endpoint.",
              evidenceSnapshotId: priceSnap.id,
              value: priceSnap.metricValue,
              unit: priceSnap.metricUnit,
              source: priceSnap.source,
              endpointRef: priceSnap.endpointRef,
              observedAt: priceSnap.observedAt,
              dataStatus: priceSnap.dataStatus,
            },
            {
              claim: "Market cap observed via CoinGecko detail endpoint.",
              evidenceSnapshotId: mcapSnap.id,
              value: mcapSnap.metricValue,
              unit: mcapSnap.metricUnit,
              source: mcapSnap.source,
              endpointRef: mcapSnap.endpointRef,
              observedAt: mcapSnap.observedAt,
              dataStatus: mcapSnap.dataStatus,
            },
          ],
        });
      }
      const rawSnap = (input.rawEvidenceSnapshots ?? [])[0]!;
      return JSON.stringify({
        decision: "ACCEPT",
        riskScore: 10,
        classification: "low",
        recommendation: "approve",
        confidence: 0.9,
        objections: [
          {
            title: "Minor market volatility",
            severity: "low",
            rationale: "Everything looks acceptable to external LLM.",
            evidenceSnapshotId: rawSnap.id,
          },
        ],
        policyViolations: [],
        reasonsToReject: [],
        reconsiderationConditions: [],
        missingOrUnreliableEvidence: [],
        disagreementWithAnalyst: "Agreeing mostly with Analyst thesis here.",
        citedClaims: [
          {
            claim: "Checked spot price snapshot directly.",
            evidenceSnapshotId: rawSnap.id,
            value: 185,
            unit: "USD",
            source: "coingecko",
            endpointRef: "/api/v3/coins/solana",
            observedAt: rawSnap.observedAt,
            dataStatus: "available",
          },
        ],
      });
    });

    const result = await runDeliberationWorkflow({
      proposal,
      policy: overview.activePolicy,
      treasurySnapshot: unconfiguredTreasury,
      coingecko,
      connection: buildMockSolanaConnection(150),
      nowMs: fixedNow,
      customInvoker,
    });

    expect(result.terminalStatus).toBe("needs_more_data");
    expect(result.bundle.riskAssessment?.decision).toBe("REQUEST_MORE_DATA");
    expect(result.bundle.treasurerProposal).toBeNull();
    // Verify Analyst unavailable status flags were deterministically pinned
    const analystRep = result.bundle.agentReports.find((r) => r.agentType === "analyst");
    expect((analystRep?.reasoning as { securityInfoStatus?: string }).securityInfoStatus).toBe("unavailable");
  });

  it("handles agent validation failures gracefully without advancing or losing trace", async () => {
    const overview = await getCommitteeOverview();
    const fixedNow = Date.parse("2026-12-14T12:00:00Z");
    const coingecko = new CoinGeckoClient({
      fetchImpl: buildHealthyCoinGeckoFetch(),
      now: () => fixedNow,
    });

    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 20,
      discoveryReason: "Agent schema failure test case.",
      discoveryScore: 60,
    });

    const badInvoker = vi.fn().mockResolvedValue('{"malformed": true}');

    const result = await runDeliberationWorkflow({
      proposal,
      policy: overview.activePolicy,
      treasurySnapshot: HEALTHY_TREASURY,
      coingecko,
      connection: buildMockSolanaConnection(150),
      nowMs: fixedNow,
      customInvoker: badInvoker,
    });

    expect(result.terminalStatus).toBe("failed");
    expect(result.bundle.proposal.status).toBe("failed");
    expect(result.bundle.agentExecutions[0]?.status).toBe("failed");
    expect(result.bundle.riskAssessment).toBeNull();
    expect(result.bundle.treasurerProposal).toBeNull();
  });

  it("validates API payloads, guards unauthenticated/researching state, and preserves existing amount", async () => {
    const overview = await getCommitteeOverview();
    const chairKp = Keypair.generate();
    await addOrUpdateCommitteeMember({
      committeeId: overview.committee.id,
      walletAddress: chairKp.publicKey.toBase58(),
      displayName: "M2 Test Chair",
      role: "chair",
      actor: "test",
    });

    const signAuth = (action: string, targetId: string, bodyStr = "") => {
      const ts = new Date().toISOString();
      const nonce = randomUUID();
      const msg = buildWalletAuthMessage({
        action,
        committeeId: overview.committee.id,
        targetId,
        timestamp: ts,
        nonce,
        bodySha256: sha256BodyHex(bodyStr),
      });
      const pkcs8 = Buffer.concat([
        Buffer.from("302e020100300506032b657004220420", "hex"),
        Buffer.from(chairKp.secretKey.slice(0, 32)),
      ]);
      const sig = sign(
        null,
        Buffer.from(msg, "utf8"),
        createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" })
      ).toString("base64");
      return {
        "x-wallet-address": chairKp.publicKey.toBase58(),
        "x-wallet-signature": sig,
        "x-wallet-timestamp": ts,
        "x-wallet-nonce": nonce,
      };
    };

    const badRes = await createProposalRoute(
      new Request("http://localhost/api/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposedAmountUsd: -5 }),
      })
    );
    expect(badRes).toBeInstanceOf(NextResponse);
    expect(badRes.status).toBe(400);

    const createBody = JSON.stringify({
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 140,
      discoveryReason: "Route contract validation test proposal for Solana Devnet.",
    });

    const unauthRes = await createProposalRoute(
      new Request("http://localhost/api/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: createBody,
      })
    );
    expect(unauthRes.status).toBe(401);

    const createRes = await createProposalRoute(
      new Request("http://localhost/api/proposals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signAuth("CREATE_PROPOSAL", overview.committee.id, createBody),
        },
        body: createBody,
      })
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as { proposal: { id: string } };
    const proposalId = createdJson.proposal.id;

    // Simulate active in-flight deliberation lock
    await updateProposalStatus({
      proposalId,
      toStatus: "researching",
      changedBy: "test",
      reason: "Simulate active run",
    });

    const conflictDeliberate = await deliberateRoute(
      new Request(`http://localhost/api/proposals/${proposalId}/deliberate`, {
        method: "POST",
        headers: signAuth("DELIBERATE_PROPOSAL", proposalId),
      }),
      { params: Promise.resolve({ id: proposalId }) }
    );
    expect(conflictDeliberate.status).toBe(409);

    const wfBody = JSON.stringify({ proposalId });
    const conflictWorkflow = await workflowRoute(
      new Request("http://localhost/api/committee/workflow", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signAuth("RUN_WORKFLOW", proposalId, wfBody),
        },
        body: wfBody,
      })
    );
    expect(conflictWorkflow.status).toBe(409);

    // Ensure non-defaulted proposalId did not clobber $140 down to $20
    const afterBundle = await getCommitteeProposalBundle(proposalId);
    expect(afterBundle?.proposal.proposedAmountUsd).toBe(140);

    const listRes = await listProposalsRoute(new Request("http://localhost/api/proposals"));
    expect(listRes.status).toBe(200);
    const detailRes = await proposalDetailRoute(
      new Request(`http://localhost/api/proposals/${proposalId}`),
      { params: Promise.resolve({ id: proposalId }) }
    );
    expect(detailRes.status).toBe(200);
    const reportsRes = await proposalReportsRoute(
      new Request(`http://localhost/api/proposals/${proposalId}/reports`),
      { params: Promise.resolve({ id: proposalId }) }
    );
    expect(reportsRes.status).toBe(200);
    const evidenceRes = await proposalEvidenceRoute(
      new Request(`http://localhost/api/proposals/${proposalId}/evidence`),
      { params: Promise.resolve({ id: proposalId }) }
    );
    expect(evidenceRes.status).toBe(200);
  });

  it("blocks placeholder or rogue token mints with UNAPPROVED_TOKEN even if coingeckoId matches", async () => {
    const overview = await getCommitteeOverview();
    const fixedNow = Date.parse("2026-12-14T12:00:00Z");
    const coingecko = new CoinGeckoClient({
      fetchImpl: buildHealthyCoinGeckoFetch(),
      now: () => fixedNow,
    });

    const noPlatformCg = new CoinGeckoClient({
      fetchImpl: vi.fn<typeof fetch>().mockImplementation(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/coins/solana")) {
          return jsonResp({
            id: "solana",
            symbol: "sol",
            name: "Solana",
            platforms: {},
            market_data: {
              current_price: { usd: 185 },
              market_cap: { usd: 88_000_000_000 },
              total_volume: { usd: 4_200_000_000 },
            },
            tickers: [
              {
                base: "SOL",
                target: "USDT",
                bid_ask_spread_percentage: 0.05,
                converted_volume: { usd: 450_000_000 },
                is_anomaly: false,
                is_stale: false,
              },
            ],
            last_updated: "2026-12-14T12:00:00Z",
          });
        }
        return buildHealthyCoinGeckoFetch()(input);
      }),
      now: () => fixedNow,
    });

    const placeholderProposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: "unavailable:coingecko:solana",
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 20,
      discoveryReason: "Placeholder mint when CoinGecko omits platforms.solana must fail UNAPPROVED_TOKEN.",
      discoveryScore: 60,
    });

    const placeholderResult = await runDeliberationWorkflow({
      proposal: placeholderProposal,
      policy: overview.activePolicy,
      treasurySnapshot: HEALTHY_TREASURY,
      coingecko: noPlatformCg,
      connection: buildMockSolanaConnection(150),
      nowMs: fixedNow,
    });
    expect(placeholderResult.terminalStatus).toBe("blocked_by_risk");
    expect(placeholderResult.bundle.riskAssessment?.policyViolations).toContain("UNAPPROVED_TOKEN");

    const rogueMintProposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
      tokenSymbol: "SOL",
      tokenName: "Spoofed Mint",
      proposedAmountUsd: 20,
      discoveryReason: "Mismatched mint for approved coingeckoId must be rejected.",
      discoveryScore: 60,
    });

    const rogueResult = await runDeliberationWorkflow({
      proposal: rogueMintProposal,
      policy: overview.activePolicy,
      treasurySnapshot: HEALTHY_TREASURY,
      coingecko,
      connection: buildMockSolanaConnection(150),
      nowMs: fixedNow,
    });
    expect(rogueResult.terminalStatus).toBe("blocked_by_risk");
    expect(rogueResult.bundle.riskAssessment?.policyViolations).toContain("UNAPPROVED_TOKEN");
  });

  it("blocks Treasurer on zero reserve headroom, stale upstream last_updated_at, and empty approvedRoutes", async () => {
    const overview = await getCommitteeOverview();
    const fixedNow = Date.parse("2026-12-14T12:00:00Z");

    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 20,
      discoveryReason: "Direct Treasurer edge-case guardrail test.",
      discoveryScore: 70,
    });

    const mockAcceptRisk = {
      id: "00000000-0000-4000-8000-000000000777",
      proposalId: proposal.id,
      agentReportId: "00000000-0000-4000-8000-000000000778",
      riskScore: 15,
      classification: "low" as const,
      decision: "ACCEPT" as const,
      objections: [],
      policyViolations: [],
      reasonsToReject: [],
      reconsiderationConditions: [],
      isBlocking: false,
      createdAt: "2026-12-14T12:00:00Z",
    };

    // Stale upstream CoinGecko simple/price timestamp (> 120s old)
    const staleCg = new CoinGeckoClient({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        jsonResp({
          solana: {
            usd: 185,
            last_updated_at: Math.floor(Date.parse("2026-12-14T11:55:00Z") / 1000),
          },
        })
      ),
      now: () => fixedNow,
    });
    const stalePrep = await runTreasurerAgent({
      proposal,
      policy: overview.activePolicy,
      riskAssessment: mockAcceptRisk,
      coingecko: staleCg,
      treasurySnapshot: HEALTHY_TREASURY,
      nowMs: fixedNow,
    });
    expect(stalePrep.output.recommendation).toBe("block");
    expect(stalePrep.treasurerProposal.swapQuoteStatus).toBe("unavailable");

    // Zero reserve headroom (availableStablecoinBalance == minStablecoinReserveUsd = 100) + empty approvedRoutes
    const freshCg = new CoinGeckoClient({
      fetchImpl: buildHealthyCoinGeckoFetch(),
      now: () => fixedNow,
    });
    const tightTreasury: TreasurySnapshot = {
      ...HEALTHY_TREASURY,
      availableStablecoinBalance: overview.activePolicy.minStablecoinReserveUsd,
    };
    const blockedPrep = await runTreasurerAgent({
      proposal,
      policy: { ...overview.activePolicy, approvedRoutes: [] },
      riskAssessment: mockAcceptRisk,
      coingecko: freshCg,
      treasurySnapshot: tightTreasury,
      nowMs: fixedNow,
    });
    expect(blockedPrep.output.recommendation).toBe("block");
    expect(blockedPrep.treasurerProposal.isBlocked).toBe(true);
  });
});
