#!/usr/bin/env node
/**
 * Squads v4 Devnet multisig provisioning for the AI Investment Committee.
 *
 * Creates a real Squads v4 multisig on Solana Devnet using @sqds/multisig:
 *   - members  = committee wallet pubkeys (chair + signer)
 *   - threshold = M-of-N approvals required on-chain
 *   - treasury  = protocol treasury read live from the Squads ProgramConfig
 *
 * Prerequisites:
 *   - The `creator`/`createKey` payer keypair must hold Devnet SOL
 *     (get it from https://faucet.solana.com — the public RPC faucet is closed).
 *
 * Usage:
 *   node scripts/squads-devnet-setup.mjs \
 *     --create-key /tmp/devnet-keys/chair.json \
 *     --members /tmp/devnet-keys/chair.json,/tmp/devnet-keys/signer.json \
 *     --threshold 1
 *
 * Prints the Multisig PDA and Vault PDA to put into:
 *   NEXT_PUBLIC_MULTISIG_ADDRESS=<multisigPda>
 *   NEXT_PUBLIC_TREASURY_VAULT_ADDRESS=<vaultPda>   (treasury holdings live here)
 */
import fs from "node:fs";
import { Connection, Keypair } from "@solana/web3.js";
import * as sqds from "@sqds/multisig";

function arg(name, dflt) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const RPC = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const createKeyPath = arg("create-key", "/tmp/devnet-keys/chair.json");
const memberPaths = (arg("members", createKeyPath) || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const threshold = parseInt(arg("threshold", "1"), 10);
const timeLock = parseInt(arg("time-lock", "0"), 10);

if (!fs.existsSync(createKeyPath)) {
  console.error(`create-key file not found: ${createKeyPath}`);
  process.exit(1);
}
const createKey = Keypair.fromSecretKey(
  new Uint8Array(JSON.parse(fs.readFileSync(createKeyPath, "utf8")))
);
const members = memberPaths.map((p) =>
  Keypair.fromSecretKey(new Uint8Array(JSON.parse(fs.readFileSync(p, "utf8"))))
);
if (members.length === 0) members.push(createKey);
if (threshold < 1 || threshold > members.length) {
  console.error(`threshold must be 1..${members.length}`);
  process.exit(1);
}

const connection = new Connection(RPC, "confirmed");
const genesis = await connection.getGenesisHash();
if (genesis !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") {
  console.error("Refusing: RPC endpoint is not Solana Devnet (genesis mismatch).");
  process.exit(1);
}

// Read the protocol treasury live from the Squads ProgramConfig account.
const [programConfigPda] = sqds.getProgramConfigPda({ programId: sqds.PROGRAM_ID });
const configInfo = await connection.getAccountInfo(programConfigPda, "confirmed");
if (!configInfo) {
  console.error("Squads ProgramConfig not found on this cluster.");
  process.exit(1);
}
const [programConfig] = sqds.accounts.ProgramConfig.fromAccountInfo(configInfo);
const treasury = programConfig.treasury;
console.log("Squads protocol treasury:", treasury.toBase58());

const [multisigPda] = sqds.getMultisigPda({
  createKey: createKey.publicKey,
  programId: sqds.PROGRAM_ID,
});
const [vaultPda] = sqds.getVaultPda({
  multisigPda,
  index: 0,
  programId: sqds.PROGRAM_ID,
});
console.log("Multisig PDA:", multisigPda.toBase58());
console.log("Vault PDA (index 0):", vaultPda.toBase58());
console.log("Members:", members.map((m) => m.publicKey.toBase58()).join(", "));
console.log("Threshold:", `${threshold}-of-${members.length}`);

const existing = await connection.getAccountInfo(multisigPda, "confirmed");
if (existing) {
  console.log("Multisig already exists on Devnet; nothing to do.");
  process.exit(0);
}

const balance = await connection.getBalance(createKey.publicKey, "confirmed");
console.log(`Creator balance: ${(balance / 1e9).toFixed(6)} SOL`);
if (balance < 5_000_000) {
  console.error(
    "Insufficient Devnet SOL to create the multisig (~0.005+ SOL for rent/fees). " +
      "Fund the createKey address from https://faucet.solana.com first."
  );
  process.exit(2);
}

const { blockhash } = await connection.getLatestBlockhash("confirmed");
const tx = sqds.transactions.multisigCreateV2({
  blockhash,
  treasury,
  createKey: createKey.publicKey,
  creator: createKey.publicKey,
  multisigPda,
  configAuthority: null,
  threshold,
  members: members.map((m) => ({
    key: m.publicKey,
    permissions: { mask: 7 }, // Initiate | Vote | Execute
  })),
  timeLock,
  rentCollector: null,
  memo: "ai-investment-committee devnet multisig",
  programId: sqds.PROGRAM_ID,
});

// multisigCreateV2 requires signatures from `creator` and `createKey`
// (identical here, so a single signature covers both).
tx.sign([createKey]);
const raw = tx.serialize();
const signature = await connection.sendRawTransaction(raw, { skipPreflight: false });
console.log("Broadcast signature:", signature);
const latest = await connection.getLatestBlockhash("confirmed");
const conf = await connection.confirmTransaction(
  { signature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight },
  "confirmed"
);
if (conf.value.err) {
  console.error("Confirmation failed:", JSON.stringify(conf.value.err));
  process.exit(1);
}
console.log("Multisig created and confirmed:", signature);
console.log("\nSet in .env.local:");
console.log(`NEXT_PUBLIC_MULTISIG_ADDRESS=${multisigPda.toBase58()}`);
console.log(`NEXT_PUBLIC_TREASURY_VAULT_ADDRESS=${vaultPda.toBase58()}  # fund this vault PDA with devnet SOL/USDC`);
console.log("\nExplorer:", `https://explorer.solana.com/tx/${signature}?cluster=devnet`);
