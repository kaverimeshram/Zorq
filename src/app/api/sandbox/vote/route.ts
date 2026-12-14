import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { decodeSignatureBytes, verifyEd25519WalletSignature } from "@/lib/auth/wallet-auth";
import { consumeAuthNonce } from "@/lib/db/governance-repo";
import { evaluateLivePolicy } from "@/lib/policy/live-evaluate";
import { buildSandboxVoteMessage } from "@/lib/sandbox/message";
import {
  loadSandboxFeePayer,
  recordSandboxVote,
  simulateOutsiderSquadsProposal,
  type OutsiderSquadsCheck,
} from "@/lib/sandbox/devnet";
import { apiErrorResponse } from "@/lib/schemas/api";
import { createDevnetConnection } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MIN_PAYER_LAMPORTS = 20_000_000;

const BodySchema = z.object({
  walletAddress: z.string().min(32).max(44),
  decision: z.enum(["approve", "reject"]),
  amountUsd: z.number().positive().max(1_000_000),
  tokenAddress: z.string().min(32).max(44),
  coingeckoId: z.string().min(1).max(100).nullable().optional(),
  timestamp: z.string().datetime(),
  nonce: z.string().min(8).max(100),
  signature: z.string().min(1).max(200),
});

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Request body must be valid JSON.");
  }
  const parsed = BodySchema.safeParse(json);
  if (!parsed.success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid sandbox vote.", { issues: parsed.error.issues });
  }
  const body = parsed.data;

  let outsider: PublicKey;
  try {
    outsider = new PublicKey(body.walletAddress);
    new PublicKey(body.tokenAddress);
  } catch {
    return apiErrorResponse(400, "ERR_VALIDATION", "Wallet and token must be Solana addresses.");
  }
  if (Math.abs(Date.now() - Date.parse(body.timestamp)) > MAX_CLOCK_SKEW_MS) {
    return apiErrorResponse(401, "ERR_UNAUTHORIZED", "Vote signature expired. Sign again.");
  }

  const message = buildSandboxVoteMessage(body);
  const signature = decodeSignatureBytes(body.signature);
  if (!signature || !verifyEd25519WalletSignature({ walletAddress: body.walletAddress, message, signature: body.signature })) {
    return apiErrorResponse(401, "ERR_UNAUTHORIZED", "Signature does not match the demo wallet.");
  }
  const fresh = await consumeAuthNonce({
    walletAddress: body.walletAddress,
    nonce: `sandbox:${body.nonce}`,
    expiresAtIso: new Date(Date.now() + MAX_CLOCK_SKEW_MS * 2).toISOString(),
  });
  if (!fresh) return apiErrorResponse(401, "ERR_UNAUTHORIZED", "This signed vote was already used.");

  try {
    const { overview, evaluation } = await evaluateLivePolicy({
      amountUsd: body.amountUsd,
      tokenAddress: body.tokenAddress,
      coingeckoId: body.coingeckoId ?? undefined,
      network: "devnet",
    });
    const symbol =
      overview.activePolicy.approvedTokens.find((t) => t.mint === body.tokenAddress)?.symbol ??
      `${body.tokenAddress.slice(0, 4)}…`;

    const payer = loadSandboxFeePayer();
    let voteTx: { signature: string; explorerUrl: string } | null = null;
    let squads: OutsiderSquadsCheck | null = null;
    let onchainNote: string | null = null;

    if (!payer) {
      onchainNote = "Devnet recording is not configured on this server.";
    } else {
      const connection = createDevnetConnection();
      const balance = await connection.getBalance(payer.publicKey, "confirmed");
      if (balance < MIN_PAYER_LAMPORTS) {
        onchainNote = "The sandbox fee wallet is out of Devnet SOL; your vote was checked but not recorded.";
      } else {
        const memo = `Klyro judge sandbox: ${body.decision.toUpperCase()} $${body.amountUsd.toFixed(2)} ${symbol}; rules said ${evaluation.decision}. Real treasury untouched.`;
        const [sig, check] = await Promise.all([
          recordSandboxVote({ connection, payer, walletAddress: body.walletAddress, message, signature, memo }),
          body.decision === "approve"
            ? simulateOutsiderSquadsProposal({
                connection,
                payer,
                outsider,
                multisigAddress: overview.committee.multisigAddress,
              })
            : Promise.resolve(null),
        ]);
        voteTx = { signature: sig, explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=devnet` };
        squads = check;
      }
    }

    return NextResponse.json({ evaluation, symbol, voteTx, squads, onchainNote, signedMessage: message });
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_WORKFLOW_FAILED",
      error instanceof Error ? error.message : "Sandbox vote failed"
    );
  }
}
