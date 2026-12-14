import { createHash } from "node:crypto";
import { Keypair, PublicKey, Transaction, type Connection } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { CoinGeckoClient } from "@/lib/market/coingecko";
import {
  buildRestrictedSmallTradeTransaction,
  simulateDevnetTransaction,
  submitAndConfirmDevnetTransaction,
} from "@/lib/solana/executor";
import { fetchVerifiedExecutionQuote } from "@/lib/solana/quotes";
import {
  buildSquadsAnchorTransaction,
  inspectSquadsMultisig,
  SQUADS_V4_PROGRAM_ID,
} from "@/lib/solana/squads";
import type { TreasuryPolicy } from "@/types/domain";

const TEST_POLICY: TreasuryPolicy = {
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

const FIXED_NOW = Date.parse("2026-12-14T12:00:30Z");

describe("Solana Quotes, Squads v4 Inspection & Devnet Executor", () => {
  it("never fabricates devnet-amm pool quotes and builds hash-anchored devnet-test-escrow quotes", async () => {
    const cg = new CoinGeckoClient({
      now: () => FIXED_NOW,
      fetchImpl: vi.fn<typeof fetch>().mockImplementation(async () =>
        new Response(
          JSON.stringify({
            solana: { usd: 180, last_updated_at: Math.floor(Date.parse("2026-12-14T12:00:00Z") / 1000) },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      ),
    });

    const ammQuote = await fetchVerifiedExecutionQuote({
      coingeckoId: "solana",
      inputStablecoinMint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
      outputTokenMint: "So11111111111111111111111111111111111111112",
      amountUsd: 20,
      policy: TEST_POLICY,
      coingecko: cg,
      preferredRouteId: "devnet-amm",
      dexFetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: { data: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      ),
      nowMs: FIXED_NOW,
    });
    expect(ammQuote.quoteStatus).toBe("unavailable");
    expect(ammQuote.quotePriceUsd).toBeNull();

    const escrowQuote = await fetchVerifiedExecutionQuote({
      coingeckoId: "solana",
      inputStablecoinMint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
      outputTokenMint: "So11111111111111111111111111111111111111112",
      amountUsd: 20,
      policy: TEST_POLICY,
      coingecko: cg,
      preferredRouteId: "devnet-test-escrow",
      nowMs: FIXED_NOW,
    });
    expect(escrowQuote.quoteStatus).toBe("available");
    expect(escrowQuote.quotePriceUsd).toBe(180);
    expect(escrowQuote.quoteHash).toHaveLength(64);
  });

  it("parses Squads v4 Multisig PDA layout from Devnet RPC and detects missing/unconfigured PDAs", async () => {
    const multisigPk = Keypair.generate().publicKey;
    const m1 = Keypair.generate().publicKey;
    const m2 = Keypair.generate().publicKey;

    // Squads v4 Multisig Anchor account layout with real discriminator + rent_collector=None + bump + 2 members
    const disc = createHash("sha256").update("account:Multisig").digest().subarray(0, 8);
    const buf = Buffer.alloc(96 + 4 + 2 * 33);
    disc.copy(buf, 0);
    buf.writeUInt16LE(2, 72); // threshold = 2
    buf.writeBigUInt64LE(BigInt(4), 78); // transactionIndex = 4
    buf.writeBigUInt64LE(BigInt(1), 86); // staleTransactionIndex = 1
    buf[94] = 0; // rent_collector = None
    buf[95] = 255; // bump
    buf.writeUInt32LE(2, 96); // members Vec length = 2
    m1.toBuffer().copy(buf, 100);
    buf[100 + 32] = 7;
    m2.toBuffer().copy(buf, 100 + 33);
    buf[100 + 65] = 7;

    const mockConn = {
      getAccountInfo: vi.fn().mockResolvedValue({
        owner: SQUADS_V4_PROGRAM_ID,
        data: buf,
      }),
      getLatestBlockhash: vi.fn().mockResolvedValue({
        blockhash: "11111111111111111111111111111111",
        lastValidBlockHeight: 100,
      }),
    } as unknown as Connection;

    const status = await inspectSquadsMultisig({
      multisigAddress: multisigPk.toBase58(),
      connection: mockConn,
    });
    expect(status.status).toBe("ok");
    expect(status.threshold).toBe(2);
    expect(status.transactionIndex).toBe(4);
    expect(status.staleTransactionIndex).toBe(1);
    expect(status.membersCount).toBe(2);

    const anchor = await buildSquadsAnchorTransaction({
      connection: mockConn,
      feePayer: m1.toBase58(),
      multisigAddress: multisigPk.toBase58(),
      nextTransactionIndex: 5,
      proposalId: "prop-123",
      quoteHash: "abc123",
      policyVersion: 2,
      amountUsd: 50,
      routeId: "devnet-test-escrow",
    });
    expect(anchor.squadsTransactionIndex).toBe(5);
    expect(() => new PublicKey(anchor.squadsProposalPda)).not.toThrow();

    const unconfigured = await inspectSquadsMultisig({
      multisigAddress: "11111111111111111111111111111111",
      connection: mockConn,
    });
    expect(unconfigured.status).toBe("unconfigured");
  });

  it("enforces restricted executor separation and handles Devnet simulation & submission", async () => {
    const execKp = Keypair.generate();
    const vaultKp = Keypair.generate();

    const mockConn = {
      getLatestBlockhash: vi.fn().mockResolvedValue({
        blockhash: "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N",
        lastValidBlockHeight: 200,
      }),
      simulateTransaction: vi
        .fn()
        .mockResolvedValueOnce({ value: { err: null, logs: ["Program log: OK"], unitsConsumed: 450 } })
        .mockResolvedValueOnce({
          value: { err: { InstructionError: [0, "InsufficientFunds"] }, logs: ["Program failed"], unitsConsumed: 120 },
        }),
      sendRawTransaction: vi.fn().mockResolvedValue("5mockDevnetSig111"),
      confirmTransaction: vi.fn().mockResolvedValue({ value: { err: null } }),
    } as unknown as Connection;

    // Security invariant: restricted keypair cannot match main vault
    await expect(
      buildRestrictedSmallTradeTransaction({
        connection: mockConn,
        executorKeypair: execKp,
        mainTreasuryAddress: execKp.publicKey.toBase58(),
        escrowRecipient: null,
        proposalId: "prop-1",
        policyVersion: 1,
        amountUsd: 15,
        quoteHash: "hash1",
        routeId: "devnet-test-escrow",
      })
    ).rejects.toThrow(/SECURITY INVARIANT/);

    const built = await buildRestrictedSmallTradeTransaction({
      connection: mockConn,
      executorKeypair: execKp,
      mainTreasuryAddress: vaultKp.publicKey.toBase58(),
      escrowRecipient: null,
      proposalId: "prop-1",
      policyVersion: 1,
      amountUsd: 15,
      quoteHash: "hash1",
      routeId: "devnet-test-escrow",
    });

    const parsedTx = Transaction.from(Buffer.from(built.serializedTxBase64, "base64"));
    expect(parsedTx.signatures.length).toBeGreaterThan(0);

    const simOk = await simulateDevnetTransaction({
      connection: mockConn,
      serializedTxBase64: built.serializedTxBase64,
    });
    expect(simOk.passed).toBe(true);
    expect(simOk.unitsConsumed).toBe(450);

    const simFail = await simulateDevnetTransaction({
      connection: mockConn,
      serializedTxBase64: built.serializedTxBase64,
    });
    expect(simFail.passed).toBe(false);
    expect(simFail.errorMessage).toContain("InsufficientFunds");

    const submitted = await submitAndConfirmDevnetTransaction({
      connection: mockConn,
      rawSignedTx: Buffer.from(built.serializedTxBase64, "base64"),
    });
    expect(submitted.signature).toBe("5mockDevnetSig111");
    expect(submitted.explorerUrl).toContain("cluster=devnet");
  });
});
