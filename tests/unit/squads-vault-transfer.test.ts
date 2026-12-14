import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { buildSquadsVaultTransferTransaction, deriveAssociatedTokenAddress, deriveSquadsVaultPda } from "@/lib/solana/squads";

const SQUADS_PROGRAM_ID = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

describe("buildSquadsVaultTransferTransaction", () => {
  it("builds one member-signed create/propose/approve/execute transaction moving vault stablecoin", async () => {
    const member = Keypair.generate().publicKey;
    const multisig = Keypair.generate().publicKey;
    const mint = Keypair.generate().publicKey;
    const recipient = Keypair.generate().publicKey;
    const connection = {
      getLatestBlockhash: vi.fn().mockResolvedValue({
        blockhash: Keypair.generate().publicKey.toBase58(),
        lastValidBlockHeight: 1,
      }),
    } as unknown as Connection;

    const built = await buildSquadsVaultTransferTransaction({
      connection,
      member: member.toBase58(),
      multisigAddress: multisig.toBase58(),
      nextTransactionIndex: 3,
      stablecoinMint: mint.toBase58(),
      stablecoinDecimals: 6,
      recipientOwner: recipient.toBase58(),
      amountRaw: 25_000_000n,
      proposalId: "970197c0-9ae4-4121-a82c-a9757204e592",
      quoteHash: "a".repeat(64),
    });

    const bytes = Buffer.from(built.serializedTxBase64, "base64");
    expect(bytes.length).toBeLessThanOrEqual(1232);
    const tx = Transaction.from(bytes);
    expect(tx.feePayer?.equals(member)).toBe(true);
    expect(tx.instructions.slice(0, 4).every((ix) => ix.programId.toBase58() === SQUADS_PROGRAM_ID)).toBe(true);
    expect(tx.instructions).toHaveLength(5);

    const vault = deriveSquadsVaultPda(multisig, 0);
    expect(built.vaultPda).toBe(vault.toBase58());
    const execute = tx.instructions[3]!;
    const keys = execute.keys.map((k) => k.pubkey.toBase58());
    expect(keys).toContain(deriveAssociatedTokenAddress(vault, mint).toBase58());
    expect(keys).toContain(deriveAssociatedTokenAddress(recipient, mint).toBase58());
    expect(keys).toContain(TOKEN_PROGRAM_ID);
    const vaultMeta = execute.keys.find((k) => k.pubkey.equals(vault));
    expect(vaultMeta?.isSigner).toBe(false);
    expect(new PublicKey(built.squadsProposalPda)).toBeInstanceOf(PublicKey);
  });
});
