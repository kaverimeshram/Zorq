import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { verifyEd25519WalletSignature } from "@/lib/auth/wallet-auth";
import { buildSandboxVoteMessage } from "@/lib/sandbox/message";

describe("judge sandbox vote signing", () => {
  const kp = Keypair.generate();
  const fields = {
    walletAddress: kp.publicKey.toBase58(),
    decision: "approve" as const,
    amountUsd: 40,
    tokenAddress: "So11111111111111111111111111111111111111112",
    timestamp: "2026-12-15T00:00:00.000Z",
    nonce: "nonce-12345",
  };

  it("verifies a browser-style demo wallet signature on the server", () => {
    const message = buildSandboxVoteMessage(fields);
    const sig = ed25519.sign(new TextEncoder().encode(message), kp.secretKey.slice(0, 32));
    const signature = Buffer.from(sig).toString("base64");
    expect(verifyEd25519WalletSignature({ walletAddress: fields.walletAddress, message, signature })).toBe(true);
  });

  it("rejects a signature when the vote is changed after signing", () => {
    const sig = ed25519.sign(new TextEncoder().encode(buildSandboxVoteMessage(fields)), kp.secretKey.slice(0, 32));
    const tampered = buildSandboxVoteMessage({ ...fields, amountUsd: 4000 });
    expect(
      verifyEd25519WalletSignature({
        walletAddress: fields.walletAddress,
        message: tampered,
        signature: Buffer.from(sig).toString("base64"),
      })
    ).toBe(false);
  });
});
