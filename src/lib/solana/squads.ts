import { createHash } from "node:crypto";
import {
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  type Connection,
} from "@solana/web3.js";
import {
  buildApproveAndExecuteInstructions,
  buildAtomicVaultExecutionInstructions,
  inspectMultisigWithSdk,
  isSquadsV4SdkAvailable,
  loadSquadsV4Sdk,
} from "@/lib/solana/squads-v4-sdk";
import type { SquadsMultisigStatus } from "@/types/domain";

const SQUADS_MULTISIG_DISCRIMINATOR = createHash("sha256")
  .update("account:Multisig")
  .digest()
  .subarray(0, 8);

export const SQUADS_V4_PROGRAM_ID = new PublicKey(
  "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf"
);
export const MEMO_PROGRAM_ID = new PublicKey(
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"
);

export function deriveSquadsVaultPda(
  multisigPda: PublicKey,
  vaultIndex = 0
): PublicKey {
  const indexBuf = Buffer.from([vaultIndex & 0xff]);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("multisig"), multisigPda.toBuffer(), Buffer.from("vault"), indexBuf],
    SQUADS_V4_PROGRAM_ID
  );
  return pda;
}

export function deriveSquadsTransactionPda(
  multisigPda: PublicKey,
  transactionIndex: bigint
): PublicKey {
  const idxBuf = Buffer.alloc(8);
  idxBuf.writeBigUInt64LE(transactionIndex);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("multisig"), multisigPda.toBuffer(), Buffer.from("transaction"), idxBuf],
    SQUADS_V4_PROGRAM_ID
  );
  return pda;
}

export function deriveSquadsProposalPda(
  multisigPda: PublicKey,
  transactionIndex: bigint
): PublicKey {
  const idxBuf = Buffer.alloc(8);
  idxBuf.writeBigUInt64LE(transactionIndex);
  const [pda] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("multisig"),
      multisigPda.toBuffer(),
      Buffer.from("transaction"),
      idxBuf,
      Buffer.from("proposal"),
    ],
    SQUADS_V4_PROGRAM_ID
  );
  return pda;
}

/**
 * Inspects a live Squads v4 Multisig PDA on Solana Devnet.
 * Never fabricates on-chain threshold or proposal state if the account is absent or RPC is unreachable.
 */
export async function inspectSquadsMultisig(params: {
  multisigAddress: string | null;
  connection: Connection;
}): Promise<SquadsMultisigStatus> {
  if (
    !params.multisigAddress ||
    params.multisigAddress === "11111111111111111111111111111111" ||
    params.multisigAddress.startsWith("Unconfigured")
  ) {
    return {
      configured: false,
      existsOnDevnet: false,
      multisigAddress: params.multisigAddress,
      vaultPda: null,
      threshold: null,
      transactionIndex: null,
      staleTransactionIndex: null,
      membersCount: null,
      status: "unconfigured",
      note: "Set NEXT_PUBLIC_MULTISIG_ADDRESS to a live Devnet Squads v4 Multisig PDA.",
    };
  }

  let multisigPda: PublicKey;
  try {
    multisigPda = new PublicKey(params.multisigAddress);
  } catch {
    return {
      configured: false,
      existsOnDevnet: false,
      multisigAddress: params.multisigAddress,
      vaultPda: null,
      threshold: null,
      transactionIndex: null,
      staleTransactionIndex: null,
      membersCount: null,
      status: "unconfigured",
      note: "Configured multisig address is not a valid Solana base58 public key.",
    };
  }

  const vaultPda = deriveSquadsVaultPda(multisigPda, 0).toBase58();

  try {
    // Authoritative decode via the official @sqds/multisig SDK when available.
    const sdkState = await inspectMultisigWithSdk({
      multisigAddress: multisigPda.toBase58(),
      connection: params.connection,
    });
    if (sdkState) {
      return {
        configured: true,
        existsOnDevnet: true,
        multisigAddress: sdkState.multisigPda,
        vaultPda: sdkState.vaultPda,
        threshold: sdkState.threshold,
        transactionIndex: sdkState.transactionIndex,
        staleTransactionIndex: sdkState.staleTransactionIndex,
        membersCount: sdkState.members.length,
        status: "ok",
        note: `Verified Squads v4 Devnet multisig via @sqds/multisig SDK (threshold=${sdkState.threshold}/${sdkState.members.length}, txIndex=${sdkState.transactionIndex}).`,
      };
    }

    const account = await params.connection.getAccountInfo(multisigPda, "confirmed");
    if (!account) {
      return {
        configured: true,
        existsOnDevnet: false,
        multisigAddress: multisigPda.toBase58(),
        vaultPda,
        threshold: null,
        transactionIndex: null,
        staleTransactionIndex: null,
        membersCount: null,
        status: "unavailable",
        note: "Squads v4 Multisig PDA not found on Solana Devnet (create/initialize vault on Devnet first).",
      };
    }

    const ownedBySquads = account.owner.equals(SQUADS_V4_PROGRAM_ID);
    const data = account.data;
    const validDiscriminator =
      data.length >= 8 && data.subarray(0, 8).equals(SQUADS_MULTISIG_DISCRIMINATOR);
    // Squads v4 Multisig Anchor layout:
    // 8B discriminator + 32B createKey + 32B configAuthority + 2B threshold (u16 LE)
    // + 4B timeLock + 8B transactionIndex (u64) + 8B staleTransactionIndex (u64)
    // + rent_collector (Option<Pubkey>: 1B flag + optional 32B) + 1B bump + 4B members Vec len
    if (ownedBySquads && validDiscriminator && data.length >= 100) {
      const threshold = data.readUInt16LE(72);
      const transactionIndex = Number(data.readBigUInt64LE(78));
      const staleTransactionIndex = Number(data.readBigUInt64LE(86));
      const hasRentCollector = data[94] === 1;
      const bumpOffset = hasRentCollector ? 127 : 95;
      const membersLenOffset = bumpOffset + 1;
      const membersCount =
        data.length >= membersLenOffset + 4 ? data.readUInt32LE(membersLenOffset) : null;
      return {
        configured: true,
        existsOnDevnet: true,
        multisigAddress: multisigPda.toBase58(),
        vaultPda,
        threshold,
        transactionIndex,
        staleTransactionIndex,
        membersCount,
        status: "ok",
        note: `Verified Squads v4 Devnet multisig account (${account.data.length} bytes, threshold=${threshold}/${membersCount ?? "?"}).`,
      };
    }

    return {
      configured: true,
      existsOnDevnet: true,
      multisigAddress: multisigPda.toBase58(),
      vaultPda,
      threshold: null,
      transactionIndex: null,
      staleTransactionIndex: null,
      membersCount: null,
      status: "unavailable",
      note: !ownedBySquads
        ? `Account exists on Devnet but is owned by ${account.owner.toBase58()} rather than Squads v4 (${SQUADS_V4_PROGRAM_ID.toBase58()}).`
        : "Account is owned by Squads v4 but is not a valid Multisig PDA discriminator/layout.",
    };
  } catch (err) {
    return {
      configured: true,
      existsOnDevnet: false,
      multisigAddress: multisigPda.toBase58(),
      vaultPda,
      threshold: null,
      transactionIndex: null,
      staleTransactionIndex: null,
      membersCount: null,
      status: "unavailable",
      note: err instanceof Error ? err.message : "Failed to query Squads v4 account on Devnet RPC.",
    };
  }
}

/**
 * Constructs an unsigned Solana Devnet transaction carrying Squads proposal PDA metadata
 * and an immutable Memo audit anchor so the Human Chair / Second Signer can simulate & sign via Wallet Adapter.
 */
export async function buildSquadsAnchorTransaction(params: {
  connection: Connection;
  feePayer: string;
  multisigAddress: string;
  nextTransactionIndex: number;
  proposalId: string;
  quoteHash: string;
  policyVersion: number;
  amountUsd: number;
  routeId: string;
}): Promise<{
  serializedTxBase64: string;
  squadsProposalPda: string;
  squadsTransactionIndex: number;
  blockhash: string;
}> {
  const payerPubkey = new PublicKey(params.feePayer);
  const multisigPubkey = new PublicKey(params.multisigAddress);
  const idx = BigInt(params.nextTransactionIndex);
  const proposalPda = deriveSquadsProposalPda(multisigPubkey, idx).toBase58();
  const txPda = deriveSquadsTransactionPda(multisigPubkey, idx).toBase58();

  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");

  const memoPayload = JSON.stringify({
    app: "ai-investment-committee",
    network: "devnet",
    proposalId: params.proposalId,
    policyVersion: params.policyVersion,
    amountUsd: params.amountUsd,
    routeId: params.routeId,
    quoteHash: params.quoteHash.slice(0, 24),
    squadsProposalPda: proposalPda,
    squadsTxPda: txPda,
  });

  const tx = new Transaction({
    recentBlockhash: blockhash,
    feePayer: payerPubkey,
  });

  tx.add(
    new TransactionInstruction({
      programId: MEMO_PROGRAM_ID,
      keys: [{ pubkey: payerPubkey, isSigner: true, isWritable: false }],
      data: Buffer.from(memoPayload, "utf8"),
    })
  );

    const serialized = tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });

  return {
    serializedTxBase64: serialized.toString("base64"),
    squadsProposalPda: proposalPda,
    squadsTransactionIndex: params.nextTransactionIndex,
    blockhash,
  };
}

export interface SquadsIntegrationCapabilities {
  sdkInstalled: boolean;
  pdaInspectionImplemented: boolean;
  proposalStatusInspectionImplemented: boolean;
  memoAnchorImplemented: boolean;
  vaultTxSdkReady: boolean;
  installCommand: string;
}

export async function getSquadsCapabilities(): Promise<SquadsIntegrationCapabilities> {
  const sdkInstalled = await isSquadsV4SdkAvailable();

  return {
    sdkInstalled,
    pdaInspectionImplemented: true,
    proposalStatusInspectionImplemented: true,
    memoAnchorImplemented: true,
    vaultTxSdkReady: sdkInstalled,
    installCommand: "pnpm add @sqds/multisig",
  };
}

export async function inspectSquadsProposalAccount(params: {
  multisigAddress: string;
  transactionIndex: number;
  connection: Connection;
}): Promise<{ proposalPda: string; existsOnDevnet: boolean; owner: string | null }> {
  const multisigPda = new PublicKey(params.multisigAddress);
  const proposalPda = deriveSquadsProposalPda(multisigPda, BigInt(params.transactionIndex));
  try {
    const info = await params.connection.getAccountInfo(proposalPda, "confirmed");
    return {
      proposalPda: proposalPda.toBase58(),
      existsOnDevnet: Boolean(info),
      owner: info ? info.owner.toBase58() : null,
    };
  } catch {
    return {
      proposalPda: proposalPda.toBase58(),
      existsOnDevnet: false,
      owner: null,
    };
  }
}

const SPL_TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export function deriveAssociatedTokenAddress(owner: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), SPL_TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  )[0];
}

function splTransferCheckedInstruction(params: {
  source: PublicKey;
  mint: PublicKey;
  destination: PublicKey;
  owner: PublicKey;
  amountRaw: bigint;
  decimals: number;
}): TransactionInstruction {
  const data = Buffer.alloc(10);
  data.writeUInt8(12, 0); // TransferChecked
  data.writeBigUInt64LE(params.amountRaw, 1);
  data.writeUInt8(params.decimals, 9);
  return new TransactionInstruction({
    programId: SPL_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: params.source, isSigner: false, isWritable: true },
      { pubkey: params.mint, isSigner: false, isWritable: false },
      { pubkey: params.destination, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

/**
 * Real Squads v4 vault execution: one member-signed transaction creates a vault
 * transaction that moves `amountRaw` of the committee stablecoin from the
 * Squads vault to the execution escrow, opens and approves its proposal, and
 * executes it. Requires an on-chain threshold of 1 for the signing member.
 */
export async function buildSquadsVaultTransferTransaction(params: {
  connection: Connection;
  member: string;
  multisigAddress: string;
  nextTransactionIndex: number;
  stablecoinMint: string;
  stablecoinDecimals: number;
  recipientOwner: string;
  amountRaw: bigint;
  proposalId: string;
  quoteHash: string;
  /** "propose" (multisig threshold >= 2): create, propose and approve only; another member executes. */
  phase?: "atomic" | "propose";
}): Promise<{
  serializedTxBase64: string;
  squadsProposalPda: string;
  squadsTransactionIndex: number;
  vaultPda: string;
}> {
  const member = new PublicKey(params.member);
  const multisigPda = new PublicKey(params.multisigAddress);
  const mint = new PublicKey(params.stablecoinMint);
  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  const vaultIndexPda = deriveSquadsVaultPda(multisigPda, 0);
  const transferIx = splTransferCheckedInstruction({
    source: deriveAssociatedTokenAddress(vaultIndexPda, mint),
    mint,
    destination: deriveAssociatedTokenAddress(new PublicKey(params.recipientOwner), mint),
    owner: vaultIndexPda,
    amountRaw: params.amountRaw,
    decimals: params.stablecoinDecimals,
  });

  const built = await buildAtomicVaultExecutionInstructions({
    connection: params.connection,
    multisigPda,
    transactionIndex: BigInt(params.nextTransactionIndex),
    member,
    innerInstructions: [transferIx],
    recentBlockhash: blockhash,
    memo: `klyro:${params.proposalId}`,
    phase: params.phase,
  });

  const tx = new Transaction({ recentBlockhash: blockhash, feePayer: member });
  tx.add(
    ...built.instructions,
    new TransactionInstruction({
      programId: MEMO_PROGRAM_ID,
      keys: [{ pubkey: member, isSigner: true, isWritable: false }],
      data: Buffer.from(
        JSON.stringify({ app: "klyro", proposalId: params.proposalId, quoteHash: params.quoteHash.slice(0, 16) }),
        "utf8"
      ),
    })
  );

  const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  return {
    serializedTxBase64: serialized.toString("base64"),
    squadsProposalPda: built.proposalPda.toBase58(),
    squadsTransactionIndex: params.nextTransactionIndex,
    vaultPda: built.vaultPda.toBase58(),
  };
}

/**
 * Second signature on a 2-of-2 vault transaction: the other member approves the
 * existing Squads proposal and executes it in one transaction.
 */
export async function buildSquadsApproveAndExecuteTransaction(params: {
  connection: Connection;
  member: string;
  multisigAddress: string;
  transactionIndex: number;
  proposalId: string;
  quoteHash: string;
}): Promise<{ serializedTxBase64: string; squadsProposalPda: string }> {
  const member = new PublicKey(params.member);
  const built = await buildApproveAndExecuteInstructions({
    connection: params.connection,
    multisigPda: new PublicKey(params.multisigAddress),
    transactionIndex: BigInt(params.transactionIndex),
    member,
  });
  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ recentBlockhash: blockhash, feePayer: member });
  tx.add(
    ...built.instructions,
    new TransactionInstruction({
      programId: MEMO_PROGRAM_ID,
      keys: [{ pubkey: member, isSigner: true, isWritable: false }],
      data: Buffer.from(
        JSON.stringify({
          app: "klyro",
          step: "second_approval",
          proposalId: params.proposalId,
          quoteHash: params.quoteHash.slice(0, 16),
        }),
        "utf8"
      ),
    })
  );
  return {
    serializedTxBase64: tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    squadsProposalPda: built.proposalPda.toBase58(),
  };
}

/**
 * Autonomous small-trade execution through a Squads v4 spending limit: the agent's
 * executor key may move at most the limit's amount per period, only to the limit's
 * destinations, straight from the multisig vault. Squads enforces the cap on chain.
 */
export async function buildSquadsSpendingLimitTransferTransaction(params: {
  connection: Connection;
  /** Signs server-side (agent mandate). Omit and pass `member` to return an unsigned tx for a wallet. */
  executorKeypair?: Keypair;
  member?: string;
  memoMode?: "agent_mandate" | "chair_mandate";
  multisigAddress: string;
  spendingLimitAddress: string;
  stablecoinMint: string;
  stablecoinDecimals: number;
  recipientOwner: string;
  amountRaw: bigint;
  proposalId: string;
  quoteHash: string;
}): Promise<{ serializedTxBase64: string; vaultPda: string }> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) throw new Error("Squads v4 SDK unavailable; cannot build spending-limit transfer.");
  const multisigPda = new PublicKey(params.multisigAddress);
  const spendingLimit = new PublicKey(params.spendingLimitAddress);
  const mint = new PublicKey(params.stablecoinMint);
  const destination = new PublicKey(params.recipientOwner);
  const executor =
    params.executorKeypair?.publicKey ?? (params.member ? new PublicKey(params.member) : null);
  if (!executor) throw new Error("Spending-limit transfer needs an executor keypair or member address.");

  const limit = await sdk.accounts.SpendingLimit.fromAccountAddress(params.connection, spendingLimit);
  if (!limit.multisig.equals(multisigPda)) throw new Error("Spending limit belongs to a different multisig.");
  if (!limit.mint.equals(mint)) throw new Error("Spending limit is for a different mint than the treasury stablecoin.");
  if (!limit.members.some((m) => m.equals(executor))) {
    throw new Error(`${executor.toBase58()} is not a member of the Squads spending limit.`);
  }
  if (limit.destinations.length > 0 && !limit.destinations.some((d) => d.equals(destination))) {
    throw new Error("Escrow recipient is not an allowed destination of the Squads spending limit.");
  }
  const periodSeconds = [0, 86_400, 604_800, 2_592_000][Number(limit.period)] ?? 0;
  const lastReset = Number(limit.lastReset.toString());
  const periodElapsed = periodSeconds > 0 && Date.now() / 1000 - lastReset >= periodSeconds;
  const remainingRaw = periodElapsed
    ? BigInt(limit.amount.toString())
    : BigInt(limit.remainingAmount.toString());
  if (params.amountRaw > remainingRaw) {
    throw new Error(
      `Squads spending limit has ${remainingRaw} raw units left this period; trade needs ${params.amountRaw}.`
    );
  }

  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  const useIx = sdk.instructions.spendingLimitUse({
    multisigPda,
    member: executor,
    spendingLimit,
    mint,
    vaultIndex: limit.vaultIndex,
    amount: Number(params.amountRaw),
    decimals: params.stablecoinDecimals,
    destination,
    memo: `klyro:${params.proposalId}`,
  });
  const tx = new Transaction({ recentBlockhash: blockhash, feePayer: executor });
  tx.add(
    useIx,
    new TransactionInstruction({
      programId: MEMO_PROGRAM_ID,
      keys: [{ pubkey: executor, isSigner: true, isWritable: false }],
      data: Buffer.from(
        JSON.stringify({
          app: "klyro",
          mode: params.memoMode ?? "agent_mandate",
          proposalId: params.proposalId,
          quoteHash: params.quoteHash.slice(0, 16),
        }),
        "utf8"
      ),
    })
  );
  if (params.executorKeypair) tx.sign(params.executorKeypair);
  return {
    serializedTxBase64: tx
      .serialize({ requireAllSignatures: Boolean(params.executorKeypair), verifySignatures: false })
      .toString("base64"),
    vaultPda: deriveSquadsVaultPda(multisigPda, limit.vaultIndex).toBase58(),
  };
}
