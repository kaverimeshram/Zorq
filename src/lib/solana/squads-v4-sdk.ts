import {
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
  type Connection,
  type TransactionInstruction,
} from "@solana/web3.js";

/**
 * Squads v4 SDK integration layer (@sqds/multisig).
 *
 * The SDK is an optional-but-installed dependency; all access goes through
 * dynamic import so the app still builds/runs if it is ever absent.
 * Nothing here fabricates on-chain state: every helper either builds real
 * instruction transactions via the official SDK or decodes real accounts.
 */

export const SQUADS_V4_SDK_PACKAGE = "@sqds/multisig";

export interface SquadsV4Sdk {
  PROGRAM_ID: PublicKey;
  accounts: typeof import("@sqds/multisig").accounts;
  instructions: typeof import("@sqds/multisig").instructions;
  transactions: typeof import("@sqds/multisig").transactions;
  pda: typeof import("@sqds/multisig");
  generated: typeof import("@sqds/multisig").generated;
  types: typeof import("@sqds/multisig").types;
  utils: typeof import("@sqds/multisig").utils;
}

let cachedSdk: SquadsV4Sdk | null | undefined;

export async function loadSquadsV4Sdk(): Promise<SquadsV4Sdk | null> {
  if (cachedSdk !== undefined) return cachedSdk;
  try {
    const mod = await import("@sqds/multisig");
    cachedSdk = {
      PROGRAM_ID: mod.PROGRAM_ID,
      accounts: mod.accounts,
      instructions: mod.instructions,
      transactions: mod.transactions,
      pda: mod,
      generated: mod.generated,
      types: mod.types,
      utils: mod.utils,
    };
  } catch {
    cachedSdk = null;
  }
  return cachedSdk;
}

export async function isSquadsV4SdkAvailable(): Promise<boolean> {
  return (await loadSquadsV4Sdk()) !== null;
}

export interface SquadsMultisigSdkState {
  multisigPda: string;
  createKey: string;
  configAuthority: string | null;
  threshold: number;
  timeLock: number;
  transactionIndex: number;
  staleTransactionIndex: number;
  members: { key: string; permissions: unknown }[];
  vaultPda: string;
  rentCollector: string | null;
}

/**
 * Authoritative on-chain decode of a Squads v4 Multisig account via the SDK codec.
 * Returns null when the account is absent, not owned by the program, or undecodable.
 */
export async function inspectMultisigWithSdk(params: {
  multisigAddress: string;
  connection: Connection;
}): Promise<SquadsMultisigSdkState | null> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) return null;

  let multisigPda: PublicKey;
  try {
    multisigPda = new PublicKey(params.multisigAddress);
  } catch {
    return null;
  }

  const info = await params.connection.getAccountInfo(multisigPda, "confirmed");
  if (!info || !info.owner.equals(sdk.PROGRAM_ID)) return null;

  try {
    const [multisig] = sdk.accounts.Multisig.fromAccountInfo(info);
    const [vaultPda] = sdk.pda.getVaultPda({ multisigPda, index: 0, programId: sdk.PROGRAM_ID });
    return {
      multisigPda: multisigPda.toBase58(),
      createKey: multisig.createKey.toBase58(),
      configAuthority: multisig.configAuthority.equals(PublicKey.default)
        ? null
        : multisig.configAuthority.toBase58(),
      threshold: multisig.threshold,
      timeLock: multisig.timeLock,
      transactionIndex: Number(multisig.transactionIndex),
      staleTransactionIndex: Number(multisig.staleTransactionIndex),
      members: multisig.members.map((m) => ({
        key: m.key.toBase58(),
        permissions: m.permissions,
      })),
      vaultPda: vaultPda.toBase58(),
      rentCollector: multisig.rentCollector ? multisig.rentCollector.toBase58() : null,
    };
  } catch {
    return null;
  }
}

/**
 * Builds an unsigned Squads v4 `multisigCreateV2` transaction.
 * Must be signed by `creator` and `createKey` before broadcast.
 */
export async function buildMultisigCreateV2Transaction(params: {
  blockhash: string;
  treasury: PublicKey;
  createKey: PublicKey;
  creator: PublicKey;
  threshold: number;
  memberPubkeys: PublicKey[];
  timeLock?: number;
  configAuthority?: PublicKey | null;
  rentCollector?: PublicKey | null;
  memo?: string;
}): Promise<{ transaction: VersionedTransaction; multisigPda: PublicKey; vaultPda: PublicKey }> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) throw new Error("@sqds/multisig SDK is not installed.");

  const [multisigPda] = sdk.pda.getMultisigPda({ createKey: params.createKey, programId: sdk.PROGRAM_ID });
  const [vaultPda] = sdk.pda.getVaultPda({ multisigPda, index: 0, programId: sdk.PROGRAM_ID });

  const members = params.memberPubkeys.map((key) => ({
    key,
    permissions: {
      mask: 0, // placeholder replaced below with all-permissions mask
    },
  }));
  // Squads v4 Member permissions bitmask: Initiate(1)|Vote(2)|Execute(4) = 7
  for (const m of members) (m.permissions as { mask: number }).mask = 7;

  const tx = sdk.transactions.multisigCreateV2({
    blockhash: params.blockhash,
    treasury: params.treasury,
    createKey: params.createKey,
    creator: params.creator,
    multisigPda,
    configAuthority: params.configAuthority ?? null,
    threshold: params.threshold,
    members: members as Parameters<typeof sdk.transactions.multisigCreateV2>[0]["members"],
    timeLock: params.timeLock ?? 0,
    rentCollector: params.rentCollector ?? null,
    memo: params.memo,
    programId: sdk.PROGRAM_ID,
  });

  return { transaction: tx, multisigPda, vaultPda };
}

/**
 * Builds the inner `TransactionMessage` for wrapping in a Squads vault
 * transaction. `payerKey` is typically the vault PDA.
 */
export function buildVaultInnerMessage(params: {
  payerKey: PublicKey;
  recentBlockhash: string;
  instructions: import("@solana/web3.js").TransactionInstruction[];
}): TransactionMessage {
  return new TransactionMessage({
    payerKey: params.payerKey,
    recentBlockhash: params.recentBlockhash,
    instructions: params.instructions,
  });
}

/**
 * Builds an unsigned `vaultTransactionCreate` VersionedTransaction that stores
 * `transactionMessage` (the inner vault instructions) under `transactionIndex`.
 */
export async function buildVaultTransactionCreateTransaction(params: {
  blockhash: string;
  feePayer: PublicKey;
  multisigPda: PublicKey;
  transactionIndex: bigint;
  creator: PublicKey;
  vaultIndex?: number;
  ephemeralSigners?: number;
  transactionMessage: TransactionMessage;
  memo?: string;
}): Promise<VersionedTransaction> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) throw new Error("@sqds/multisig SDK is not installed.");
  return sdk.transactions.vaultTransactionCreate({
    blockhash: params.blockhash,
    feePayer: params.feePayer,
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    creator: params.creator,
    vaultIndex: params.vaultIndex ?? 0,
    ephemeralSigners: params.ephemeralSigners ?? 0,
    transactionMessage: params.transactionMessage,
    memo: params.memo,
    programId: sdk.PROGRAM_ID,
  });
}

export async function buildProposalCreateTransaction(params: {
  blockhash: string;
  feePayer: PublicKey;
  multisigPda: PublicKey;
  transactionIndex: bigint;
  creator: PublicKey;
  isDraft?: boolean;
}): Promise<{ transaction: VersionedTransaction; proposalPda: PublicKey }> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) throw new Error("@sqds/multisig SDK is not installed.");
  const [proposalPda] = sdk.pda.getProposalPda({
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    programId: sdk.PROGRAM_ID,
  });
  const tx = sdk.transactions.proposalCreate({
    blockhash: params.blockhash,
    feePayer: params.feePayer,
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    creator: params.creator,
    isDraft: params.isDraft,
    programId: sdk.PROGRAM_ID,
  });
  return { transaction: tx, proposalPda };
}

export async function buildProposalApproveTransaction(params: {
  blockhash: string;
  feePayer: PublicKey;
  multisigPda: PublicKey;
  transactionIndex: bigint;
  member: PublicKey;
  memo?: string;
}): Promise<VersionedTransaction> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) throw new Error("@sqds/multisig SDK is not installed.");
  return sdk.transactions.proposalApprove({
    blockhash: params.blockhash,
    feePayer: params.feePayer,
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    member: params.member,
    memo: params.memo,
    programId: sdk.PROGRAM_ID,
  });
}

export async function buildVaultTransactionExecuteTransaction(params: {
  connection: Connection;
  blockhash: string;
  feePayer: PublicKey;
  multisigPda: PublicKey;
  transactionIndex: bigint;
  member: PublicKey;
}): Promise<VersionedTransaction> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) throw new Error("@sqds/multisig SDK is not installed.");
  // instructions.vaultTransactionExecute resolves lookup tables; reuse it to
  // compile the execute message without sending.
  const { instruction, lookupTableAccounts } = await sdk.instructions.vaultTransactionExecute({
    connection: params.connection,
    multisigPda: params.multisigPda,
    member: params.member,
    transactionIndex: params.transactionIndex,
    programId: sdk.PROGRAM_ID,
  });
  const message = new TransactionMessage({
    payerKey: params.feePayer,
    recentBlockhash: params.blockhash,
    instructions: [instruction],
  }).compileToV0Message(lookupTableAccounts);
  return new VersionedTransaction(message);
}

/** Sends a signed VersionedTransaction and waits for confirmation. */
export async function sendAndConfirmVersionedTransaction(params: {
  connection: Connection;
  transaction: VersionedTransaction;
  signers: import("@solana/web3.js").Signer[];
  skipPreflight?: boolean;
}): Promise<{ signature: string; slot: number }> {
  params.transaction.sign(params.signers);
  const signature = await params.connection.sendTransaction(params.transaction, {
    skipPreflight: params.skipPreflight ?? false,
  });
  const latest = await params.connection.getLatestBlockhash("confirmed");
  const conf = await params.connection.confirmTransaction(
    {
      signature,
      blockhash: latest.blockhash,
      lastValidBlockHeight: latest.lastValidBlockHeight,
    },
    "confirmed"
  );
  if (conf.value.err) {
    throw new Error(`Squads transaction failed confirmation: ${JSON.stringify(conf.value.err)}`);
  }
  return { signature, slot: conf.context.slot };
}

/**
 * Builds the four Squads v4 instructions that create, propose, approve and
 * execute a vault transaction in one atomic outer transaction. Only valid when
 * `member` alone meets the on-chain threshold (threshold 1); higher thresholds
 * need separate approvals from other members before execution.
 */
export async function buildAtomicVaultExecutionInstructions(params: {
  connection: Connection;
  multisigPda: PublicKey;
  transactionIndex: bigint;
  member: PublicKey;
  innerInstructions: TransactionInstruction[];
  recentBlockhash: string;
  vaultIndex?: number;
  memo?: string;
  /** "propose" stops after the member's approval so other members can approve and execute later. */
  phase?: "atomic" | "propose";
}): Promise<{
  instructions: TransactionInstruction[];
  vaultPda: PublicKey;
  transactionPda: PublicKey;
  proposalPda: PublicKey;
}> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) throw new Error("@sqds/multisig SDK is not installed.");
  const programId = sdk.PROGRAM_ID;
  const vaultIndex = params.vaultIndex ?? 0;
  const [vaultPda] = sdk.pda.getVaultPda({ multisigPda: params.multisigPda, index: vaultIndex, programId });
  const [transactionPda] = sdk.pda.getTransactionPda({
    multisigPda: params.multisigPda,
    index: params.transactionIndex,
    programId,
  });
  const [proposalPda] = sdk.pda.getProposalPda({
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    programId,
  });

  const innerMessage = new TransactionMessage({
    payerKey: vaultPda,
    recentBlockhash: params.recentBlockhash,
    instructions: params.innerInstructions,
  });

  const createIx = sdk.instructions.vaultTransactionCreate({
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    creator: params.member,
    vaultIndex,
    ephemeralSigners: 0,
    transactionMessage: innerMessage,
    memo: params.memo,
    programId,
  });
  const proposalIx = sdk.instructions.proposalCreate({
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    creator: params.member,
    isDraft: false,
    programId,
  });
  const approveIx = sdk.instructions.proposalApprove({
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    member: params.member,
    programId,
  });

  if (params.phase === "propose") {
    return { instructions: [createIx, proposalIx, approveIx], vaultPda, transactionPda, proposalPda };
  }

  // The vault transaction account does not exist yet, so derive the execute
  // accounts from the same compiled message the create instruction stores.
  const messageBytes = sdk.utils.transactionMessageToMultisigTransactionMessageBytes({
    message: innerMessage,
    vaultPda,
  });
  const [compiled] = sdk.types.transactionMessageBeet.deserialize(Buffer.from(messageBytes));
  const { accountMetas } = await sdk.utils.accountsForTransactionExecute({
    connection: params.connection,
    transactionPda,
    vaultPda,
    message: compiled as unknown as Parameters<typeof sdk.utils.accountsForTransactionExecute>[0]["message"],
    ephemeralSignerBumps: [],
    programId,
  });
  const executeIx = sdk.generated.createVaultTransactionExecuteInstruction(
    {
      multisig: params.multisigPda,
      member: params.member,
      proposal: proposalPda,
      transaction: transactionPda,
      anchorRemainingAccounts: accountMetas,
    },
    programId
  );

  return {
    instructions: [createIx, proposalIx, approveIx, executeIx],
    vaultPda,
    transactionPda,
    proposalPda,
  };
}

/**
 * Second-member instructions for a vault transaction that already exists on chain:
 * approve its proposal and, once the threshold is met, execute it.
 */
export async function buildApproveAndExecuteInstructions(params: {
  connection: Connection;
  multisigPda: PublicKey;
  transactionIndex: bigint;
  member: PublicKey;
}): Promise<{ instructions: TransactionInstruction[]; proposalPda: PublicKey }> {
  const sdk = await loadSquadsV4Sdk();
  if (!sdk) throw new Error("@sqds/multisig SDK is not installed.");
  const programId = sdk.PROGRAM_ID;
  const [proposalPda] = sdk.pda.getProposalPda({
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    programId,
  });
  const approveIx = sdk.instructions.proposalApprove({
    multisigPda: params.multisigPda,
    transactionIndex: params.transactionIndex,
    member: params.member,
    programId,
  });
  const { instruction: executeIx, lookupTableAccounts } = await sdk.instructions.vaultTransactionExecute({
    connection: params.connection,
    multisigPda: params.multisigPda,
    member: params.member,
    transactionIndex: params.transactionIndex,
    programId,
  });
  if (lookupTableAccounts.length > 0) {
    throw new Error("Vault transactions with address lookup tables are not supported.");
  }
  return { instructions: [approveIx, executeIx], proposalPda };
}
