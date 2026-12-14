import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  type Connection,
} from "@solana/web3.js";
import { parseServerEnv } from "@/lib/config/env";
import { decodeBase58 } from "@/lib/solana/base58";
import { MEMO_PROGRAM_ID } from "@/lib/solana/squads";

export interface SimulationOutcome {
  passed: boolean;
  logs: string[];
  unitsConsumed: number | null;
  errorMessage: string | null;
}

export function loadRestrictedExecutorKeypair(
  secretOverride?: string | null
): Keypair | null {
  const secret =
    secretOverride !== undefined ? secretOverride : parseServerEnv().devnetSmallExecutorSecret;
  if (!secret) return null;

  try {
    if (secret.startsWith("[")) {
      const arr = JSON.parse(secret) as number[];
      return Keypair.fromSecretKey(new Uint8Array(arr));
    }
    const decoded = decodeBase58(secret);
    if (decoded.length === 64) {
      return Keypair.fromSecretKey(decoded);
    }
    const b64 = Buffer.from(secret, "base64");
    if (b64.length === 64) {
      return Keypair.fromSecretKey(new Uint8Array(b64));
    }
  } catch {
    throw new Error("DEVNET_SMALL_EXECUTOR_SECRET is malformed (never printed).");
  }
  throw new Error("DEVNET_SMALL_EXECUTOR_SECRET must decode to a 64-byte Ed25519 secret key.");
}

export async function simulateDevnetTransaction(params: {
  connection: Connection;
  serializedTxBase64: string;
}): Promise<SimulationOutcome> {
  try {
    const raw = Buffer.from(params.serializedTxBase64, "base64");
    const tx = Transaction.from(raw);
    const sim = await params.connection.simulateTransaction(tx);
    if (sim.value.err) {
      return {
        passed: false,
        logs: sim.value.logs ?? [],
        unitsConsumed: sim.value.unitsConsumed ?? null,
        errorMessage: `Solana simulation failed: ${JSON.stringify(sim.value.err)}`,
      };
    }
    return {
      passed: true,
      logs: sim.value.logs ?? [],
      unitsConsumed: sim.value.unitsConsumed ?? null,
      errorMessage: null,
    };
  } catch (err) {
    return {
      passed: false,
      logs: [],
      unitsConsumed: null,
      errorMessage: err instanceof Error ? err.message : "Transaction simulation error",
    };
  }
}

export async function buildRestrictedSmallTradeTransaction(params: {
  connection: Connection;
  executorKeypair: Keypair;
  mainTreasuryAddress: string;
  expectedExecutorAddress?: string | null;
  escrowRecipient: string | null;
  proposalId: string;
  policyVersion: number;
  amountUsd: number;
  quoteHash: string;
  routeId: string;
}): Promise<{ transaction: Transaction; serializedTxBase64: string }> {
  // Cryptographic separation invariant: restricted keypair must never be the shared multisig vault
  if (params.executorKeypair.publicKey.toBase58() === params.mainTreasuryAddress) {
    throw new Error(
      "SECURITY INVARIANT: Restricted small-trade executor cannot equal main Squads multisig vault address."
    );
  }
  if (
    params.expectedExecutorAddress &&
    params.executorKeypair.publicKey.toBase58() !== params.expectedExecutorAddress
  ) {
    throw new Error(
      "Restricted executor private key does not match configured committee restrictedExecutorAddress."
    );
  }

  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    recentBlockhash: blockhash,
    feePayer: params.executorKeypair.publicKey,
  });

  const recipientPubkey = params.escrowRecipient
    ? new PublicKey(params.escrowRecipient)
    : params.executorKeypair.publicKey;

  // Real bounded Devnet transfer (1,000 lamports symbolic escrow commitment + Memo anchor)
  // Full token swap escrow instructions attach here in live pool deployments without increasing lamports authority
  tx.add(
    SystemProgram.transfer({
      fromPubkey: params.executorKeypair.publicKey,
      toPubkey: recipientPubkey,
      lamports: 1000,
    }),
    new TransactionInstruction({
      programId: MEMO_PROGRAM_ID,
      keys: [
        {
          pubkey: params.executorKeypair.publicKey,
          isSigner: true,
          isWritable: false,
        },
      ],
      data: Buffer.from(
        JSON.stringify({
          app: "ai-investment-committee",
          mode: "restricted_auto",
          network: "devnet",
          proposalId: params.proposalId,
          policyVersion: params.policyVersion,
          amountUsd: params.amountUsd,
          routeId: params.routeId,
          quoteHash: params.quoteHash.slice(0, 24),
        }),
        "utf8"
      ),
    })
  );

  tx.sign(params.executorKeypair);
  const serializedTxBase64 = tx.serialize().toString("base64");
  return { transaction: tx, serializedTxBase64 };
}

export async function submitAndConfirmDevnetTransaction(params: {
  connection: Connection;
  rawSignedTx: Buffer;
  onBroadcast?: (signature: string, explorerUrl: string) => Promise<void>;
}): Promise<{ signature: string; explorerUrl: string }> {
  const signature = await params.connection.sendRawTransaction(params.rawSignedTx, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
  });
  const explorerUrl = `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
  if (params.onBroadcast) {
    await params.onBroadcast(signature, explorerUrl);
  }
  const latest = await params.connection.getLatestBlockhash("confirmed");
  const confirmation = await params.connection.confirmTransaction(
    {
      signature,
      blockhash: latest.blockhash,
      lastValidBlockHeight: latest.lastValidBlockHeight,
    },
    "confirmed"
  );
  if (confirmation.value.err) {
    throw new Error(`Devnet transaction failed confirmation: ${JSON.stringify(confirmation.value.err)}`);
  }

  return {
    signature,
    explorerUrl,
  };
}
