import {
  Ed25519Program,
  PublicKey,
  Transaction,
  TransactionInstruction,
  type Connection,
  type Keypair,
} from "@solana/web3.js";
import { parseServerEnv } from "@/lib/config/env";
import { loadRestrictedExecutorKeypair } from "@/lib/solana/executor";
import { MEMO_PROGRAM_ID } from "@/lib/solana/squads";
import { buildVaultInnerMessage, inspectMultisigWithSdk, loadSquadsV4Sdk } from "@/lib/solana/squads-v4-sdk";

/** Pays Devnet fees for judge votes. Holds no treasury rights: it is not a Squads member. */
export function loadSandboxFeePayer(): Keypair | null {
  const secret = parseServerEnv().sandboxFeePayerSecret ?? null;
  if (!secret) return null;
  try {
    return loadRestrictedExecutorKeypair(secret);
  } catch {
    throw new Error("SANDBOX_FEE_PAYER_SECRET is malformed.");
  }
}

/**
 * Writes the judge's vote to Devnet. The Ed25519 instruction makes the Solana runtime verify the
 * demo wallet's signature over the vote text, so the record proves who voted without that wallet
 * needing SOL.
 */
export async function recordSandboxVote(params: {
  connection: Connection;
  payer: Keypair;
  walletAddress: string;
  message: string;
  signature: Uint8Array;
  memo: string;
}): Promise<string> {
  const verifyIx = Ed25519Program.createInstructionWithPublicKey({
    publicKey: new PublicKey(params.walletAddress).toBytes(),
    message: Buffer.from(params.message, "utf8"),
    signature: params.signature,
  });
  const memoIx = new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [{ pubkey: params.payer.publicKey, isSigner: true, isWritable: false }],
    data: Buffer.from(params.memo, "utf8"),
  });
  const { blockhash, lastValidBlockHeight } = await params.connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: params.payer.publicKey, blockhash, lastValidBlockHeight }).add(
    verifyIx,
    memoIx
  );
  tx.sign(params.payer);
  const signature = await params.connection.sendRawTransaction(tx.serialize(), {
    preflightCommitment: "confirmed",
  });
  const conf = await params.connection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    "confirmed"
  );
  if (conf.value.err) throw new Error(`Sandbox vote failed on Devnet: ${JSON.stringify(conf.value.err)}`);
  return signature;
}

export interface OutsiderSquadsCheck {
  status: "refused" | "accepted" | "unavailable";
  reason: string;
  threshold: number | null;
  memberCount: number | null;
}

/**
 * Simulates the demo wallet trying to open a vault transaction on the real treasury multisig.
 * Nothing is sent; the Squads program's answer comes from Devnet.
 */
export async function simulateOutsiderSquadsProposal(params: {
  connection: Connection;
  payer: Keypair;
  outsider: PublicKey;
  multisigAddress: string;
}): Promise<OutsiderSquadsCheck> {
  const sdk = await loadSquadsV4Sdk();
  const state = await inspectMultisigWithSdk({
    multisigAddress: params.multisigAddress,
    connection: params.connection,
  });
  if (!sdk || !state) {
    return { status: "unavailable", reason: "Squads multisig not readable.", threshold: null, memberCount: null };
  }
  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  const vaultPda = new PublicKey(state.vaultPda);
  const tx = sdk.transactions.vaultTransactionCreate({
    blockhash,
    feePayer: params.payer.publicKey,
    multisigPda: new PublicKey(state.multisigPda),
    transactionIndex: BigInt(state.transactionIndex + 1),
    creator: params.outsider,
    rentPayer: params.payer.publicKey,
    vaultIndex: 0,
    ephemeralSigners: 0,
    transactionMessage: buildVaultInnerMessage({
      payerKey: vaultPda,
      recentBlockhash: blockhash,
      instructions: [
        new TransactionInstruction({
          programId: MEMO_PROGRAM_ID,
          keys: [],
          data: Buffer.from("judge sandbox: move treasury funds", "utf8"),
        }),
      ],
    }),
    programId: sdk.PROGRAM_ID,
  });
  const sim = await params.connection.simulateTransaction(tx, {
    sigVerify: false,
    replaceRecentBlockhash: true,
  });
  const logs = sim.value.logs ?? [];
  const anchorLine = logs.find((l) => l.includes("Error Code:")) ?? "";
  const code = anchorLine.match(/Error Code: (\w+)/)?.[1];
  const text = anchorLine.match(/Error Message: (.+?)\.?$/)?.[1];
  const reason =
    code && text ? `${code}: ${text}` : sim.value.err ? JSON.stringify(sim.value.err) : "Accepted in simulation.";
  return {
    status: sim.value.err ? "refused" : "accepted",
    reason,
    threshold: state.threshold,
    memberCount: state.members.length,
  };
}
