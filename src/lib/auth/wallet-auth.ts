import { createHash, createPublicKey, verify } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { decodeBase58 } from "@/lib/solana/base58";
import type { Member, MemberRole } from "@/types/domain";

// ASN.1 SPKI DER prefix for 32-byte raw Ed25519 public keys
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const MAX_PAST_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_FUTURE_CLOCK_SKEW_MS = 30 * 1000;

export class WalletAuthError extends Error {
  readonly status: 400 | 401 | 403;
  readonly code: "ERR_VALIDATION" | "ERR_UNAUTHORIZED" | "ERR_FORBIDDEN_ROLE";

  constructor(
    status: 400 | 401 | 403,
    code: "ERR_VALIDATION" | "ERR_UNAUTHORIZED" | "ERR_FORBIDDEN_ROLE",
    message: string
  ) {
    super(message);
    this.name = "WalletAuthError";
    this.status = status;
    this.code = code;
  }
}

export function sha256BodyHex(rawBody: string): string {
  return createHash("sha256").update(rawBody, "utf8").digest("hex");
}

export function buildWalletAuthMessage(params: {
  action: string;
  committeeId: string;
  targetId: string;
  timestamp: string;
  nonce: string;
  bodySha256: string;
}): string {
  return `ai-investment-committee|${params.action}|${params.committeeId}|${params.targetId}|${params.timestamp}|${params.nonce}|${params.bodySha256}`;
}

export function decodeSignatureBytes(signature: string): Uint8Array | null {
  const trimmed = signature.trim();
  if (!trimmed) return null;

  if (/^[A-Za-z0-9+/=]+$/.test(trimmed) && (trimmed.includes("+") || trimmed.includes("/") || trimmed.includes("="))) {
    const b64 = Buffer.from(trimmed, "base64");
    if (b64.length === 64) return b64;
  }

  try {
    const b58 = decodeBase58(trimmed);
    if (b58.length === 64) return b58;
  } catch {
    // Fall through to base64 try
  }

  const b64 = Buffer.from(trimmed, "base64");
  return b64.length === 64 ? b64 : null;
}

export function verifyEd25519WalletSignature(params: {
  walletAddress: string;
  message: string;
  signature: string;
}): boolean {
  let pubkeyBytes: Uint8Array;
  try {
    pubkeyBytes = new PublicKey(params.walletAddress).toBytes();
  } catch {
    return false;
  }
  if (pubkeyBytes.length !== 32) return false;

  const sigBytes = decodeSignatureBytes(params.signature);
  if (!sigBytes) return false;

  try {
    const der = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pubkeyBytes)]);
    const publicKey = createPublicKey({ key: der, format: "der", type: "spki" });
    return verify(null, Buffer.from(params.message, "utf8"), publicKey, Buffer.from(sigBytes));
  } catch {
    return false;
  }
}

export interface VerifiedMemberContext {
  member: Member;
  walletAddress: string;
  signedMessage: string;
  signature: string;
  timestamp: string;
  nonce: string;
  bodySha256: string;
}

export function authenticateCommitteeMemberRequest(params: {
  headers: Headers;
  committeeId: string;
  action: string;
  targetId: string;
  rawBody?: string;
  members: Member[];
  allowedRoles: MemberRole[];
  nowMs?: number;
}): VerifiedMemberContext {
  const walletAddress = params.headers.get("x-wallet-address")?.trim() ?? "";
  const signature = params.headers.get("x-wallet-signature")?.trim() ?? "";
  const timestamp = params.headers.get("x-wallet-timestamp")?.trim() ?? "";
  const nonce = params.headers.get("x-wallet-nonce")?.trim() ?? "";

  if (!walletAddress || !signature || !timestamp || !nonce) {
    throw new WalletAuthError(
      401,
      "ERR_UNAUTHORIZED",
      "Missing required wallet auth headers (x-wallet-address, x-wallet-signature, x-wallet-timestamp, x-wallet-nonce)."
    );
  }

  if (nonce.length < 8 || nonce.length > 128) {
    throw new WalletAuthError(
      400,
      "ERR_VALIDATION",
      "x-wallet-nonce must be between 8 and 128 characters."
    );
  }

  try {
    new PublicKey(walletAddress);
  } catch {
    throw new WalletAuthError(400, "ERR_VALIDATION", "Invalid x-wallet-address Solana public key.");
  }

  const nowMs = params.nowMs ?? Date.now();
  const parsedTsMs = Date.parse(timestamp);
  if (!Number.isFinite(parsedTsMs)) {
    throw new WalletAuthError(
      401,
      "ERR_UNAUTHORIZED",
      "x-wallet-timestamp must be a valid ISO-8601 timestamp."
    );
  }

  if (parsedTsMs < nowMs - MAX_PAST_CLOCK_SKEW_MS || parsedTsMs > nowMs + MAX_FUTURE_CLOCK_SKEW_MS) {
    throw new WalletAuthError(
      401,
      "ERR_UNAUTHORIZED",
      "Wallet signature timestamp expired or outside clock skew window (-5m / +30s)."
    );
  }

  const bodySha256 = sha256BodyHex(params.rawBody ?? "");
  const expectedMessage = buildWalletAuthMessage({
    action: params.action,
    committeeId: params.committeeId,
    targetId: params.targetId,
    timestamp,
    nonce,
    bodySha256,
  });

  const sigValid = verifyEd25519WalletSignature({
    walletAddress,
    message: expectedMessage,
    signature,
  });

  if (!sigValid) {
    throw new WalletAuthError(
      401,
      "ERR_UNAUTHORIZED",
      "Invalid Ed25519 wallet signature for requested action and payload."
    );
  }

  const member = params.members.find(
    (m) => m.committeeId === params.committeeId && m.isActive && m.walletAddress === walletAddress
  );

  if (!member) {
    throw new WalletAuthError(
      403,
      "ERR_FORBIDDEN_ROLE",
      `Wallet ${walletAddress} is not an active member of this committee.`
    );
  }

  if (!params.allowedRoles.includes(member.role)) {
    throw new WalletAuthError(
      403,
      "ERR_FORBIDDEN_ROLE",
      `Role "${member.role}" is not permitted for action "${params.action}" (requires ${params.allowedRoles.join(
        " or "
      )}).`
    );
  }

  return {
    member,
    walletAddress,
    signedMessage: expectedMessage,
    signature,
    timestamp,
    nonce,
    bodySha256,
  };
}
