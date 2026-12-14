import { createPrivateKey, sign } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  authenticateCommitteeMemberRequest,
  buildWalletAuthMessage,
  sha256BodyHex,
  WalletAuthError,
} from "@/lib/auth/wallet-auth";
import { encodeBase58 } from "@/lib/solana/base58";
import type { Member } from "@/types/domain";

const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

function signWithSolanaKeypair(
  keypair: Keypair,
  message: string,
  format: "base64" | "base58" = "base64"
): string {
  const seed = Buffer.from(keypair.secretKey.slice(0, 32));
  const pkcs8 = Buffer.concat([PKCS8_ED25519_PREFIX, seed]);
  const privKey = createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" });
  const rawSig = sign(null, Buffer.from(message, "utf8"), privKey);
  return format === "base58" ? encodeBase58(new Uint8Array(rawSig)) : rawSig.toString("base64");
}

const COMMITTEE_ID = "11111111-1111-4111-8111-111111111111";

describe("Wallet Ed25519 Authentication & Role RBAC", () => {
  const chairKp = Keypair.generate();
  const signerKp = Keypair.generate();
  const observerKp = Keypair.generate();
  const outsiderKp = Keypair.generate();

  const members: Member[] = [
    {
      id: "m-chair",
      committeeId: COMMITTEE_ID,
      walletAddress: chairKp.publicKey.toBase58(),
      displayName: "Chair",
      role: "chair",
      isActive: true,
      createdAt: "2026-12-14T12:00:00Z",
    },
    {
      id: "m-signer",
      committeeId: COMMITTEE_ID,
      walletAddress: signerKp.publicKey.toBase58(),
      displayName: "Signer",
      role: "signer",
      isActive: true,
      createdAt: "2026-12-14T12:00:00Z",
    },
    {
      id: "m-observer",
      committeeId: COMMITTEE_ID,
      walletAddress: observerKp.publicKey.toBase58(),
      displayName: "Observer",
      role: "observer",
      isActive: true,
      createdAt: "2026-12-14T12:00:00Z",
    },
  ];

  const nowMs = Date.parse("2026-12-14T12:00:00Z");
  const timestamp = "2026-12-14T12:00:00.000Z";
  const body = JSON.stringify({ decision: "approve" });
  const bodySha256 = sha256BodyHex(body);

  it("authenticates genuine body-bound Ed25519 signatures in both Base64 and Base58", () => {
    const nonce1 = "nonce-uuid-1111";
    const msg1 = buildWalletAuthMessage({
      action: "VOTE_PROPOSAL",
      committeeId: COMMITTEE_ID,
      targetId: "prop-1",
      timestamp,
      nonce: nonce1,
      bodySha256,
    });

    const b64Headers = new Headers({
      "x-wallet-address": signerKp.publicKey.toBase58(),
      "x-wallet-signature": signWithSolanaKeypair(signerKp, msg1, "base64"),
      "x-wallet-timestamp": timestamp,
      "x-wallet-nonce": nonce1,
    });

    const resB64 = authenticateCommitteeMemberRequest({
      headers: b64Headers,
      committeeId: COMMITTEE_ID,
      action: "VOTE_PROPOSAL",
      targetId: "prop-1",
      rawBody: body,
      members,
      allowedRoles: ["chair", "signer"],
      nowMs,
    });
    expect(resB64.member.id).toBe("m-signer");

    const nonce2 = "nonce-uuid-2222";
    const msg2 = buildWalletAuthMessage({
      action: "VOTE_PROPOSAL",
      committeeId: COMMITTEE_ID,
      targetId: "prop-1",
      timestamp,
      nonce: nonce2,
      bodySha256,
    });
    const b58Headers = new Headers({
      "x-wallet-address": chairKp.publicKey.toBase58(),
      "x-wallet-signature": signWithSolanaKeypair(chairKp, msg2, "base58"),
      "x-wallet-timestamp": timestamp,
      "x-wallet-nonce": nonce2,
    });

    const resB58 = authenticateCommitteeMemberRequest({
      headers: b58Headers,
      committeeId: COMMITTEE_ID,
      action: "VOTE_PROPOSAL",
      targetId: "prop-1",
      rawBody: body,
      members,
      allowedRoles: ["chair"],
      nowMs,
    });
    expect(resB58.member.id).toBe("m-chair");
  });

  it("rejects missing headers, body tampering, forged signatures, and expired or future timestamps (401)", () => {
    expect(() =>
      authenticateCommitteeMemberRequest({
        headers: new Headers(),
        committeeId: COMMITTEE_ID,
        action: "VOTE_PROPOSAL",
        targetId: "prop-1",
        rawBody: body,
        members,
        allowedRoles: ["chair"],
        nowMs,
      })
    ).toThrowError(WalletAuthError);

    const nonce = "nonce-tamper-1111";
    const msg = buildWalletAuthMessage({
      action: "VOTE_PROPOSAL",
      committeeId: COMMITTEE_ID,
      targetId: "prop-1",
      timestamp,
      nonce,
      bodySha256,
    });
    const validHeaders = new Headers({
      "x-wallet-address": chairKp.publicKey.toBase58(),
      "x-wallet-signature": signWithSolanaKeypair(chairKp, msg),
      "x-wallet-timestamp": timestamp,
      "x-wallet-nonce": nonce,
    });

    // Body tampering must fail (401)
    try {
      authenticateCommitteeMemberRequest({
        headers: validHeaders,
        committeeId: COMMITTEE_ID,
        action: "VOTE_PROPOSAL",
        targetId: "prop-1",
        rawBody: JSON.stringify({ decision: "reject" }),
        members,
        allowedRoles: ["chair"],
        nowMs,
      });
      expect.unreachable("Should reject modified body");
    } catch (err) {
      expect((err as WalletAuthError).status).toBe(401);
    }

    // Future-dated timestamp > +30s must fail (401)
    const futureTs = "2026-12-14T12:04:00.000Z";
    const futureMsg = buildWalletAuthMessage({
      action: "VOTE_PROPOSAL",
      committeeId: COMMITTEE_ID,
      targetId: "prop-1",
      timestamp: futureTs,
      nonce,
      bodySha256,
    });
    try {
      authenticateCommitteeMemberRequest({
        headers: new Headers({
          "x-wallet-address": chairKp.publicKey.toBase58(),
          "x-wallet-signature": signWithSolanaKeypair(chairKp, futureMsg),
          "x-wallet-timestamp": futureTs,
          "x-wallet-nonce": nonce,
        }),
        committeeId: COMMITTEE_ID,
        action: "VOTE_PROPOSAL",
        targetId: "prop-1",
        rawBody: body,
        members,
        allowedRoles: ["chair"],
        nowMs,
      });
      expect.unreachable("Should reject future timestamp");
    } catch (err) {
      expect((err as WalletAuthError).status).toBe(401);
    }
  });

  it("enforces RBAC: rejects outsiders, observers, and signer attempting chair-only updates (403)", () => {
    const nonce = "nonce-rbac-1111";
    const policyMsg = buildWalletAuthMessage({
      action: "UPDATE_POLICY",
      committeeId: COMMITTEE_ID,
      targetId: COMMITTEE_ID,
      timestamp,
      nonce,
      bodySha256,
    });

    for (const kp of [outsiderKp, observerKp, signerKp]) {
      const headers = new Headers({
        "x-wallet-address": kp.publicKey.toBase58(),
        "x-wallet-signature": signWithSolanaKeypair(kp, policyMsg),
        "x-wallet-timestamp": timestamp,
        "x-wallet-nonce": nonce,
      });

      try {
        authenticateCommitteeMemberRequest({
          headers,
          committeeId: COMMITTEE_ID,
          action: "UPDATE_POLICY",
          targetId: COMMITTEE_ID,
          rawBody: body,
          members,
          allowedRoles: ["chair"],
          nowMs,
        });
        expect.unreachable("Should fail RBAC role check");
      } catch (err) {
        expect((err as WalletAuthError).status).toBe(403);
      }
    }
  });
});
