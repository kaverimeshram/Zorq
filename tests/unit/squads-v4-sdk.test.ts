import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, type Connection } from "@solana/web3.js";
import {
  buildMultisigCreateV2Transaction,
  buildVaultInnerMessage,
  inspectMultisigWithSdk,
  isSquadsV4SdkAvailable,
  loadSquadsV4Sdk,
} from "@/lib/solana/squads-v4-sdk";
import {
  deriveSquadsProposalPda,
  deriveSquadsTransactionPda,
  deriveSquadsVaultPda,
  SQUADS_V4_PROGRAM_ID,
} from "@/lib/solana/squads";

describe("Squads v4 SDK integration", () => {
  it("loads the official @sqds/multisig SDK", async () => {
    const sdk = await loadSquadsV4Sdk();
    expect(sdk).not.toBeNull();
    expect(sdk!.PROGRAM_ID.toBase58()).toBe(SQUADS_V4_PROGRAM_ID.toBase58());
    expect(await isSquadsV4SdkAvailable()).toBe(true);
  });

  it("derives vault/transaction/proposal PDAs identically to the SDK", async () => {
    const sdk = (await loadSquadsV4Sdk())!;
    const createKey = Keypair.generate().publicKey;
    const [multisigPda] = sdk.pda.getMultisigPda({
      createKey,
      programId: sdk.PROGRAM_ID,
    });

    const [sdkVault] = sdk.pda.getVaultPda({
      multisigPda,
      index: 0,
      programId: sdk.PROGRAM_ID,
    });
    expect(deriveSquadsVaultPda(multisigPda, 0).toBase58()).toBe(sdkVault.toBase58());

    const index = 7n;
    const [sdkTx] = sdk.pda.getTransactionPda({
      multisigPda,
      index,
      programId: sdk.PROGRAM_ID,
    });
    const [sdkProposal] = sdk.pda.getProposalPda({
      multisigPda,
      transactionIndex: index,
      programId: sdk.PROGRAM_ID,
    });
    expect(deriveSquadsTransactionPda(multisigPda, index).toBase58()).toBe(sdkTx.toBase58());
    expect(deriveSquadsProposalPda(multisigPda, index).toBase58()).toBe(sdkProposal.toBase58());
  });

  it("builds an unsigned multisigCreateV2 transaction with correct signers", async () => {
    const sdk = (await loadSquadsV4Sdk())!;
    const createKey = Keypair.generate();
    const creator = Keypair.generate();
    const member = Keypair.generate().publicKey;
    const treasury = Keypair.generate().publicKey;

    const { transaction, multisigPda, vaultPda } = await buildMultisigCreateV2Transaction({
      blockhash: "11111111111111111111111111111111",
      treasury,
      createKey: createKey.publicKey,
      creator: creator.publicKey,
      threshold: 1,
      memberPubkeys: [member, creator.publicKey],
      timeLock: 0,
    });

    expect(transaction).toBeDefined();
    expect(multisigPda).toBeInstanceOf(PublicKey);
    expect(vaultPda).toBeInstanceOf(PublicKey);

    // Unsigned tx must list creator + createKey as required signatures
    const msg = transaction.message;
    const staticKeys = msg.staticAccountKeys.map((k) => k.toBase58());
    expect(staticKeys).toContain(createKey.publicKey.toBase58());
    expect(staticKeys).toContain(creator.publicKey.toBase58());
    void sdk;
  });

  it("builds a vault inner TransactionMessage", async () => {
    const vault = Keypair.generate().publicKey;
    const msg = buildVaultInnerMessage({
      payerKey: vault,
      recentBlockhash: "11111111111111111111111111111111",
      instructions: [],
    });
    expect(msg).toBeDefined();
    expect(msg.payerKey.toBase58()).toBe(vault.toBase58());
  });

  it("returns null when the multisig account does not exist", async () => {
    const fakeConnection = {
      getAccountInfo: async () => null,
    } as unknown as Connection;
    const result = await inspectMultisigWithSdk({
      multisigAddress: Keypair.generate().publicKey.toBase58(),
      connection: fakeConnection,
    });
    expect(result).toBeNull();
  });
});
