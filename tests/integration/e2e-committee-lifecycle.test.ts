import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, SystemProgram, Transaction, type Connection } from "@solana/web3.js";
import { buildWalletAuthMessage, sha256BodyHex } from "@/lib/auth/wallet-auth";
import { listAuditEvents, verifyCommitteeAuditChain } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import {
  addOrUpdateCommitteeMember,
  createPolicyVersion,
} from "@/lib/db/governance-repo";
import { createProposalRecord, getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";
import { resetPreviewStore } from "@/lib/db/preview-store";
import { CoinGeckoClient } from "@/lib/market/coingecko";
import * as cgModule from "@/lib/market/coingecko";
import * as solanaConnModule from "@/lib/solana/connection";
import { runDeliberationWorkflow } from "@/lib/agents/graph";
import {
  executeProposalTransaction,
  ExecutionServiceError,
  prepareProposalTransaction,
  simulateProposalTransaction,
} from "@/lib/solana/execution-service";
import { POST as updatePolicyRoute } from "@/app/api/policies/route";
import { POST as voteRoute } from "@/app/api/proposals/[id]/vote/route";
import { POST as rejectRoute } from "@/app/api/proposals/[id]/reject/route";
import { POST as submitApprovalRoute } from "@/app/api/proposals/[id]/submit-approval/route";
import { GET as auditRoute } from "@/app/api/audit/route";

const SOLANA_MINT = "So11111111111111111111111111111111111111112";
const TUSDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

function signHeaders(params: {
  keypair: Keypair;
  action: string;
  committeeId: string;
  targetId: string;
  rawBody: string;
  nonce?: string;
  timestamp?: string;
}) {
  const timestamp = params.timestamp ?? new Date().toISOString();
  const nonce = params.nonce ?? randomUUID();
  const msg = buildWalletAuthMessage({
    action: params.action,
    committeeId: params.committeeId,
    targetId: params.targetId,
    timestamp,
    nonce,
    bodySha256: sha256BodyHex(params.rawBody),
  });
  const seed = Buffer.from(params.keypair.secretKey.slice(0, 32));
  const pkcs8 = Buffer.concat([PKCS8_ED25519_PREFIX, seed]);
  const privKey = createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" });
  const signature = sign(null, Buffer.from(msg, "utf8"), privKey).toString("base64");
  return {
    "x-wallet-address": params.keypair.publicKey.toBase58(),
    "x-wallet-signature": signature,
    "x-wallet-timestamp": timestamp,
    "x-wallet-nonce": nonce,
  };
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function buildHealthyFetch(nowIso = "2026-12-14T12:00:00Z") {
  const unixTs = Math.floor(Date.parse(nowIso) / 1000);
  return vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/simple/price")) {
      return jsonResp({
        solana: {
          usd: 185,
          usd_market_cap: 88_000_000_000,
          usd_24h_vol: 4_200_000_000,
          usd_24h_change: 5.5,
          last_updated_at: unixTs,
        },
      });
    }
    if (url.includes("/market_chart")) {
      return jsonResp({
        prices: [
          [1, 165],
          [2, 170],
          [3, 176],
          [4, 180],
          [5, 185],
        ],
        market_caps: [[1, 80_000_000_000]],
        total_volumes: [
          [1, 3_000_000_000],
          [2, 3_500_000_000],
          [5, 4_200_000_000],
        ],
      });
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
        price_change_percentage_24h: 5.5,
        price_change_percentage_7d: 10.2,
        circulating_supply: 470_000_000,
      },
      tickers: [],
      last_updated: nowIso,
    });
  });
}

function buildMockSolanaRpc(options: { simulateErr?: unknown } = {}) {
  return {
    getAccountInfo: vi.fn().mockResolvedValue(null),
    getParsedAccountInfo: vi.fn().mockResolvedValue({
      context: { slot: 1 },
      value: {
        data: {
          parsed: {
            type: "mint",
            info: { decimals: 6, supply: "1000000000" },
          },
        },
      },
    }),
    getTokenLargestAccounts: vi.fn().mockResolvedValue({
      context: { slot: 1 },
      value: [{ uiAmount: 150, uiAmountString: "150", amount: "150000000" }],
    }),
    getLatestBlockhash: vi.fn().mockResolvedValue({
      blockhash: "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N",
      lastValidBlockHeight: 500,
    }),
    simulateTransaction: vi.fn().mockResolvedValue({
      value: options.simulateErr
        ? { err: options.simulateErr, logs: ["Program failed"], unitsConsumed: 150 }
        : { err: null, logs: ["Program log: Memo (len 120)"], unitsConsumed: 600 },
    }),
    sendRawTransaction: vi.fn().mockResolvedValue("DevnetConfirmedSig9999999999999"),
    confirmTransaction: vi.fn().mockResolvedValue({ value: { err: null } }),
  } as unknown as Connection;
}

describe("End-to-End Multi-Agent Governance & Devnet Execution Lifecycle", () => {
  let chairKp: Keypair;
  let signerKp: Keypair;
  let observerKp: Keypair;
  let execKp: Keypair;
  let treasuryVaultKp: Keypair;

  beforeEach(async () => {
    vi.restoreAllMocks();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    resetPreviewStore();

    chairKp = Keypair.generate();
    signerKp = Keypair.generate();
    observerKp = Keypair.generate();
    execKp = Keypair.generate();
    treasuryVaultKp = Keypair.generate();

    process.env.NEXT_PUBLIC_TREASURY_VAULT_ADDRESS = treasuryVaultKp.publicKey.toBase58();
    process.env.DEVNET_SMALL_EXECUTOR_SECRET = JSON.stringify(Array.from(execKp.secretKey));
    process.env.NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS = execKp.publicKey.toBase58();

    const overview = await getCommitteeOverview();
    await addOrUpdateCommitteeMember({
      committeeId: overview.committee.id,
      walletAddress: chairKp.publicKey.toBase58(),
      displayName: "Chairperson",
      role: "chair",
      actor: "test-setup",
    });
    await addOrUpdateCommitteeMember({
      committeeId: overview.committee.id,
      walletAddress: signerKp.publicKey.toBase58(),
      displayName: "Co-Signer",
      role: "signer",
      actor: "test-setup",
    });
    await addOrUpdateCommitteeMember({
      committeeId: overview.committee.id,
      walletAddress: observerKp.publicKey.toBase58(),
      displayName: "Observer",
      role: "observer",
      actor: "test-setup",
    });

    const healthySnapshot = {
      network: "devnet" as const,
      multisigVault: {
        label: "Main Vault",
        address: treasuryVaultKp.publicKey.toBase58(),
        configured: true,
        rpcStatus: "ok" as const,
        solBalance: 2,
        tokens: [
          {
            mint: TUSDC_MINT,
            symbol: "tUSDC",
            amount: 1000,
            decimals: 6,
            usdValue: 1000,
            priceStatus: "available" as const,
          },
        ],
        totalUsd: 1000,
      },
      restrictedExecutionAccount: {
        label: "Restricted",
        address: execKp.publicKey.toBase58(),
        configured: true,
        rpcStatus: "ok" as const,
        solBalance: 0.5,
        tokens: [],
        totalUsd: 0,
        enabled: true,
      },
      availableStablecoinBalance: 1000,
      observedAt: new Date(Date.now() - 10_000).toISOString(),
    };

    vi.spyOn(solanaConnModule, "fetchTreasurySnapshot").mockResolvedValue(healthySnapshot);
    vi.spyOn(solanaConnModule, "createDevnetConnection").mockReturnValue(buildMockSolanaRpc());
  });

  it("completes full Happy Path with replay/substitution/audit defenses", async () => {
    const fixedNow = Date.now();
    const cg = new CoinGeckoClient({
      fetchImpl: buildHealthyFetch(new Date(fixedNow - 10_000).toISOString()),
      now: () => fixedNow,
    });
    vi.spyOn(cgModule, "getCoinGeckoClient").mockReturnValue(cg);

    const overview = await getCommitteeOverview();
    const proposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 50,
      discoveryReason: "Core Solana treasury allocation",
      discoveryScore: 82,
    });

    const wf = await runDeliberationWorkflow({
      proposal,
      policy: overview.activePolicy,
      treasurySnapshot: await solanaConnModule.fetchTreasurySnapshot({
        multisigVaultAddress: treasuryVaultKp.publicKey.toBase58(),
        restrictedExecutorAddress: execKp.publicKey.toBase58(),
        stablecoinMint: TUSDC_MINT,
        knownTokens: overview.activePolicy.approvedTokens,
      }),
      coingecko: cg,
      connection: buildMockSolanaRpc(),
      nowMs: fixedNow,
    });
    expect(wf.terminalStatus).toBe("awaiting_approval");

    // Observer blocked (403)
    const obsBody = JSON.stringify({ decision: "approve", comment: "Observer check" });
    const obsResp = await voteRoute(
      new Request(`http://localhost/api/proposals/${proposal.id}/vote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signHeaders({
            keypair: observerKp,
            action: "VOTE_PROPOSAL",
            committeeId: overview.committee.id,
            targetId: proposal.id,
            rawBody: obsBody,
          }),
        },
        body: obsBody,
      }),
      { params: Promise.resolve({ id: proposal.id }) }
    );
    expect(obsResp.status).toBe(403);

    // Chair casts valid replay-protected signed vote -> approved
    const chairBody = JSON.stringify({ decision: "approve", comment: "Chair approved $50 SOL" });
    const replayableHeaders = signHeaders({
      keypair: chairKp,
      action: "VOTE_PROPOSAL",
      committeeId: overview.committee.id,
      targetId: proposal.id,
      rawBody: chairBody,
    });
    const voteResp = await voteRoute(
      new Request(`http://localhost/api/proposals/${proposal.id}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...replayableHeaders },
        body: chairBody,
      }),
      { params: Promise.resolve({ id: proposal.id }) }
    );
    expect(voteResp.status).toBe(200);
    expect(((await voteResp.json()) as { proposalStatus: string }).proposalStatus).toBe("approved");

    // Replaying identical nonce/signature must fail with 401
    const replayResp = await voteRoute(
      new Request(`http://localhost/api/proposals/${proposal.id}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...replayableHeaders },
        body: chairBody,
      }),
      { params: Promise.resolve({ id: proposal.id }) }
    );
    expect(replayResp.status).toBe(401);

    // Prepare tx
    const prep = await prepareProposalTransaction({
      proposalId: proposal.id,
      routeId: "devnet-test-escrow",
      network: "devnet",
      feePayer: chairKp.publicKey.toBase58(),
      actor: chairKp.publicKey.toBase58(),
      coingecko: cg,
      nowMs: fixedNow,
    });
    expect(prep.transaction.preparedMessageSha256).toHaveLength(64);

    // Duplicate prepare refused (409)
    await expect(
      prepareProposalTransaction({
        proposalId: proposal.id,
        routeId: "devnet-test-escrow",
        network: "devnet",
        feePayer: chairKp.publicKey.toBase58(),
        actor: chairKp.publicKey.toBase58(),
        coingecko: cg,
        nowMs: fixedNow,
      })
    ).rejects.toMatchObject({ status: 409 });

    // Simulate tx
    const sim = await simulateProposalTransaction({
      proposalId: proposal.id,
      transactionId: prep.transaction.id,
      serializedTxBase64: prep.serializedTxBase64,
      actor: chairKp.publicKey.toBase58(),
    });
    expect(sim.simulation.passed).toBe(true);

    // Unsigned or tampered tx payload fails validation without poisoning tx status
    const maliciousTx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: chairKp.publicKey,
        toPubkey: observerKp.publicKey,
        lamports: 1_000_000,
      })
    );
    maliciousTx.recentBlockhash = "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N";
    maliciousTx.feePayer = chairKp.publicKey;
    maliciousTx.sign(chairKp);
    await expect(
      executeProposalTransaction({
        proposalId: proposal.id,
        transactionId: prep.transaction.id,
        signedTxBase64: maliciousTx.serialize().toString("base64"),
        actor: chairKp.publicKey.toBase58(),
        nowMs: fixedNow,
      })
    ).rejects.toMatchObject({ status: 400 });

    // Genuinely sign prepared transaction with chairKp -> executes & confirms
    const signedTxObj = Transaction.from(Buffer.from(prep.serializedTxBase64, "base64"));
    signedTxObj.sign(chairKp);
    const genuineSignedB64 = signedTxObj.serialize().toString("base64");

    const exec = await executeProposalTransaction({
      proposalId: proposal.id,
      transactionId: prep.transaction.id,
      signedTxBase64: genuineSignedB64,
      actor: chairKp.publicKey.toBase58(),
      nowMs: fixedNow,
    });
    expect(exec.signature).toBe("DevnetConfirmedSig9999999999999");

    // Duplicate execution refused (409)
    await expect(
      executeProposalTransaction({
        proposalId: proposal.id,
        transactionId: prep.transaction.id,
        signedTxBase64: genuineSignedB64,
        actor: chairKp.publicKey.toBase58(),
        nowMs: fixedNow,
      })
    ).rejects.toBeInstanceOf(ExecutionServiceError);

    expect((await getCommitteeProposalBundle(proposal.id))?.proposal.status).toBe("executed");

    // Proposal-filtered audit query still reports committee-wide chainValid: true
    const auditResp = await auditRoute(new Request(`http://localhost/api/audit?proposalId=${proposal.id}`));
    const auditJson = (await auditResp.json()) as { chainValid: boolean };
    expect(auditJson.chainValid).toBe(true);
    expect(await verifyCommitteeAuditChain(overview.committee.id)).toBe(true);
  });

  it("executes restricted_auto and blocks 0/0 quorum bypass when policy disables autoExecutionEnabled", async () => {
    const fixedNow = Date.now();
    const cg = new CoinGeckoClient({
      fetchImpl: buildHealthyFetch(new Date(fixedNow - 10_000).toISOString()),
      now: () => fixedNow,
    });
    vi.spyOn(cgModule, "getCoinGeckoClient").mockReturnValue(cg);

    const overview = await getCommitteeOverview();
    const p2 = await createPolicyVersion({
      committeeId: overview.committee.id,
      createdBy: chairKp.publicKey.toBase58(),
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
      changeReason: "Enable restricted small_auto on Devnet",
    });

    const proposal1 = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: p2.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 15,
      discoveryReason: "Small autonomous slice #1",
      discoveryScore: 80,
    });

    const wf1 = await runDeliberationWorkflow({
      proposal: proposal1,
      policy: p2,
      treasurySnapshot: await solanaConnModule.fetchTreasurySnapshot({
        multisigVaultAddress: treasuryVaultKp.publicKey.toBase58(),
        restrictedExecutorAddress: execKp.publicKey.toBase58(),
        stablecoinMint: TUSDC_MINT,
        knownTokens: p2.approvedTokens,
      }),
      coingecko: cg,
      connection: buildMockSolanaRpc(),
      nowMs: fixedNow,
    });
    expect(wf1.terminalStatus).toBe("approved_auto");

    const prep = await prepareProposalTransaction({
      proposalId: proposal1.id,
      routeId: "devnet-test-escrow",
      network: "devnet",
      actor: chairKp.publicKey.toBase58(),
      coingecko: cg,
      nowMs: fixedNow,
    });
    expect(prep.transaction.executionMode).toBe("restricted_auto");

    await simulateProposalTransaction({
      proposalId: proposal1.id,
      transactionId: prep.transaction.id,
      actor: chairKp.publicKey.toBase58(),
    });

    const exec = await executeProposalTransaction({
      proposalId: proposal1.id,
      transactionId: prep.transaction.id,
      actor: chairKp.publicKey.toBase58(),
      nowMs: fixedNow,
    });
    expect(exec.transaction.status).toBe("confirmed");

    // Test quorum bypass defense: second auto_approved proposal created before Chair disables autoExecutionEnabled
    const proposal2 = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: p2.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 15,
      discoveryReason: "Small autonomous slice #2 before policy disables auto",
      discoveryScore: 80,
    });
    await runDeliberationWorkflow({
      proposal: proposal2,
      policy: p2,
      treasurySnapshot: await solanaConnModule.fetchTreasurySnapshot({
        multisigVaultAddress: treasuryVaultKp.publicKey.toBase58(),
        restrictedExecutorAddress: execKp.publicKey.toBase58(),
        stablecoinMint: TUSDC_MINT,
        knownTokens: p2.approvedTokens,
      }),
      coingecko: cg,
      connection: buildMockSolanaRpc(),
      nowMs: fixedNow,
    });

    await createPolicyVersion({
      committeeId: overview.committee.id,
      createdBy: chairKp.publicKey.toBase58(),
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
      autoExecutionEnabled: false, // Now requires human quorum!
      approvedTokens: overview.activePolicy.approvedTokens,
      approvedRoutes: ["devnet-test-escrow"],
      changeReason: "Disable small_auto",
    });

    await expect(
      prepareProposalTransaction({
        proposalId: proposal2.id,
        routeId: "devnet-test-escrow",
        network: "devnet",
        actor: chairKp.publicKey.toBase58(),
        coingecko: cg,
        nowMs: fixedNow,
      })
    ).rejects.toMatchObject({ status: 422, code: "ERR_POLICY_VIOLATION" });
  });

  it("blocks non-chair policy mutations, mainnet execution, tightened policy votes, and supports rejection", async () => {
    const fixedNow = Date.now();
    const cg = new CoinGeckoClient({
      fetchImpl: buildHealthyFetch(new Date(fixedNow - 10_000).toISOString()),
      now: () => fixedNow,
    });
    const overview = await getCommitteeOverview();

    const policyBody = JSON.stringify({
      maxTradeSizeUsd: 100,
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
      approvedTokens: overview.activePolicy.approvedTokens,
      approvedRoutes: ["devnet-test-escrow"],
      changeReason: "Signer attempted policy override",
    });
    const deniedPolicyResp = await updatePolicyRoute(
      new Request("http://localhost/api/policies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signHeaders({
            keypair: signerKp,
            action: "UPDATE_POLICY",
            committeeId: overview.committee.id,
            targetId: overview.committee.id,
            rawBody: policyBody,
          }),
        },
        body: policyBody,
      })
    );
    expect(deniedPolicyResp.status).toBe(403);

    await expect(
      prepareProposalTransaction({
        proposalId: "33333333-3333-4333-8333-333333333333",
        network: "mainnet",
        actor: chairKp.publicKey.toBase58(),
      })
    ).rejects.toMatchObject({ status: 422, code: "ERR_POLICY_VIOLATION" });

    // Reject path
    const rejProposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 40,
      discoveryReason: "Proposal to test rejection path",
      discoveryScore: 70,
    });
    await runDeliberationWorkflow({
      proposal: rejProposal,
      policy: overview.activePolicy,
      treasurySnapshot: await solanaConnModule.fetchTreasurySnapshot({
        multisigVaultAddress: treasuryVaultKp.publicKey.toBase58(),
        restrictedExecutorAddress: execKp.publicKey.toBase58(),
        stablecoinMint: TUSDC_MINT,
        knownTokens: overview.activePolicy.approvedTokens,
      }),
      coingecko: cg,
      connection: buildMockSolanaRpc(),
      nowMs: fixedNow,
    });

    const rejBody = JSON.stringify({ reason: "Chairperson rejected treasury timing." });
    const rejRes = await rejectRoute(
      new Request(`http://localhost/api/proposals/${rejProposal.id}/reject`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signHeaders({
            keypair: chairKp,
            action: "REJECT_PROPOSAL",
            committeeId: overview.committee.id,
            targetId: rejProposal.id,
            rawBody: rejBody,
          }),
        },
        body: rejBody,
      }),
      { params: Promise.resolve({ id: rejProposal.id }) }
    );
    expect(rejRes.status).toBe(200);
    expect((await getCommitteeProposalBundle(rejProposal.id))?.proposal.status).toBe("rejected");

    // Tightened active policy blocks late vote
    const blockedProposal = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: overview.activePolicy.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 60,
      discoveryReason: "Proposal blocked when maxTradeSizeUsd lowered to $30",
      discoveryScore: 75,
    });
    await runDeliberationWorkflow({
      proposal: blockedProposal,
      policy: overview.activePolicy,
      treasurySnapshot: await solanaConnModule.fetchTreasurySnapshot({
        multisigVaultAddress: treasuryVaultKp.publicKey.toBase58(),
        restrictedExecutorAddress: execKp.publicKey.toBase58(),
        stablecoinMint: TUSDC_MINT,
        knownTokens: overview.activePolicy.approvedTokens,
      }),
      coingecko: cg,
      connection: buildMockSolanaRpc(),
      nowMs: fixedNow,
    });

    const tightenBody = JSON.stringify({
      maxTradeSizeUsd: 30,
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
      approvedTokens: overview.activePolicy.approvedTokens,
      approvedRoutes: ["devnet-test-escrow"],
      changeReason: "Tighten maxTradeSizeUsd to $30",
    });
    const polResp = await updatePolicyRoute(
      new Request("http://localhost/api/policies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signHeaders({
            keypair: chairKp,
            action: "UPDATE_POLICY",
            committeeId: overview.committee.id,
            targetId: overview.committee.id,
            rawBody: tightenBody,
          }),
        },
        body: tightenBody,
      })
    );
    expect(polResp.status).toBe(201);

    const lateVoteBody = JSON.stringify({
      decision: "approve",
      comment: "Should be blocked by active Policy v2",
    });
    const blockedVoteResp = await voteRoute(
      new Request(`http://localhost/api/proposals/${blockedProposal.id}/vote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signHeaders({
            keypair: chairKp,
            action: "VOTE_PROPOSAL",
            committeeId: overview.committee.id,
            targetId: blockedProposal.id,
            rawBody: lateVoteBody,
          }),
        },
        body: lateVoteBody,
      }),
      { params: Promise.resolve({ id: blockedProposal.id }) }
    );
    expect(blockedVoteResp.status).toBe(422);
    expect(await listAuditEvents({ committeeId: overview.committee.id })).toBeDefined();
  });

  it("preserves broadcast signature on confirmation failure and blocks submit-approval on rejected/executed proposals", async () => {
    const fixedNow = Date.now();
    const cg = new CoinGeckoClient({
      fetchImpl: buildHealthyFetch(new Date(fixedNow - 10_000).toISOString()),
      now: () => fixedNow,
    });
    vi.spyOn(cgModule, "getCoinGeckoClient").mockReturnValue(cg);

    const overview = await getCommitteeOverview();
    const p2 = await createPolicyVersion({
      committeeId: overview.committee.id,
      createdBy: chairKp.publicKey.toBase58(),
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
      changeReason: "Test broadcast signature retention on confirm failure",
    });

    const p = await createProposalRecord({
      committeeId: overview.committee.id,
      policyVersionId: p2.id,
      coingeckoId: "solana",
      tokenAddress: SOLANA_MINT,
      tokenSymbol: "SOL",
      tokenName: "Solana",
      proposedAmountUsd: 10,
      discoveryReason: "Confirmation timeout signature retention test",
      discoveryScore: 80,
    });

    await runDeliberationWorkflow({
      proposal: p,
      policy: p2,
      treasurySnapshot: await solanaConnModule.fetchTreasurySnapshot({
        multisigVaultAddress: treasuryVaultKp.publicKey.toBase58(),
        restrictedExecutorAddress: execKp.publicKey.toBase58(),
        stablecoinMint: TUSDC_MINT,
        knownTokens: p2.approvedTokens,
      }),
      coingecko: cg,
      connection: buildMockSolanaRpc(),
      nowMs: fixedNow,
    });

    const timeoutRpc = buildMockSolanaRpc();
    (timeoutRpc as unknown as { sendRawTransaction: ReturnType<typeof vi.fn> }).sendRawTransaction =
      vi.fn().mockResolvedValue("BroadcastOnlySig77777777");
    (timeoutRpc as unknown as { confirmTransaction: ReturnType<typeof vi.fn> }).confirmTransaction =
      vi.fn().mockRejectedValue(new Error("Blockheight exceeded"));

    const prep = await prepareProposalTransaction({
      proposalId: p.id,
      routeId: "devnet-test-escrow",
      network: "devnet",
      actor: chairKp.publicKey.toBase58(),
      coingecko: cg,
      connection: timeoutRpc,
      nowMs: fixedNow,
    });
    await simulateProposalTransaction({
      proposalId: p.id,
      transactionId: prep.transaction.id,
      actor: chairKp.publicKey.toBase58(),
      connection: timeoutRpc,
    });

    await expect(
      executeProposalTransaction({
        proposalId: p.id,
        transactionId: prep.transaction.id,
        actor: chairKp.publicKey.toBase58(),
        connection: timeoutRpc,
        nowMs: fixedNow,
      })
    ).rejects.toMatchObject({ status: 502 });

    const bundle = await getCommitteeProposalBundle(p.id);
    expect(bundle?.transactions[0]?.status).toBe("failed");
    expect(bundle?.transactions[0]?.transactionSignature).toBe("BroadcastOnlySig77777777");
    expect(bundle?.transactions[0]?.explorerUrl).toContain("BroadcastOnlySig77777777");

    // Verify submit-approval blocks rejected/executed proposals
    const rejRes = await rejectRoute(
      new Request(`http://localhost/api/proposals/${p.id}/reject`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...signHeaders({
            keypair: chairKp,
            action: "REJECT_PROPOSAL",
            committeeId: overview.committee.id,
            targetId: p.id,
            rawBody: JSON.stringify({ reason: "Cancel after failed confirm" }),
          }),
        },
        body: JSON.stringify({ reason: "Cancel after failed confirm" }),
      }),
      { params: Promise.resolve({ id: p.id }) }
    );
    expect(rejRes.status).toBe(200);

    const subAfterRej = await submitApprovalRoute(
      new Request(`http://localhost/api/proposals/${p.id}/submit-approval`, {
        method: "POST",
        headers: signHeaders({
          keypair: chairKp,
          action: "SUBMIT_FOR_APPROVAL",
          committeeId: overview.committee.id,
          targetId: p.id,
          rawBody: "",
        }),
      }),
      { params: Promise.resolve({ id: p.id }) }
    );
    expect(subAfterRej.status).toBe(409);
  });
});
