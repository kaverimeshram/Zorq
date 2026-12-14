#!/usr/bin/env node
/**
 * Funds the committee treasury on Solana Devnet so the full proposal flow can
 * execute real Squads vault transactions.
 *
 *  1. Creates a committee test stablecoin (tUSDC, 6 decimals) owned by the Chair,
 *     unless NEXT_PUBLIC_TEST_STABLECOIN_MINT already points at a mint the Chair controls.
 *  2. Mints tUSDC into the Squads vault and the restricted executor.
 *  3. Creates the escrow recipient's tUSDC account and tops up SOL for fees.
 *
 * Usage: node scripts/devnet-fund-treasury.mjs --chair-key ~/.klyro-devnet-keys/chair.json [--vault 1000 --executor 300]
 * Requires NEXT_PUBLIC_TREASURY_VAULT_ADDRESS, NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS and
 * DEVNET_ESCROW_RECIPIENT in .env.local (run scripts/squads-devnet-setup.mjs first).
 */
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createMint, getMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";

const envPath = path.join(process.cwd(), ".env.local");
const env = {};
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
}
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
};

const chairKeyPath = arg("chair-key");
if (!chairKeyPath) throw new Error("--chair-key <path to funded Chair keypair JSON> is required");
const chair = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(chairKeyPath, "utf8"))));
const vault = new PublicKey(env.NEXT_PUBLIC_TREASURY_VAULT_ADDRESS);
const executor = new PublicKey(env.NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS);
const escrow = new PublicKey(env.DEVNET_ESCROW_RECIPIENT);
const rpc = env.SOLANA_RPC_URL || env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const connection = new Connection(rpc, "confirmed");

const genesis = await connection.getGenesisHash();
if (genesis !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Refusing to run: RPC is not Solana Devnet");

let mint = env.NEXT_PUBLIC_TEST_STABLECOIN_MINT ? new PublicKey(env.NEXT_PUBLIC_TEST_STABLECOIN_MINT) : null;
if (mint) {
  const info = await getMint(connection, mint).catch(() => null);
  if (!info || !info.mintAuthority?.equals(chair.publicKey)) mint = null;
}
if (!mint) {
  mint = await createMint(connection, chair, chair.publicKey, null, 6);
  console.log(`Created tUSDC mint ${mint.toBase58()}`);
}

for (const [label, owner, amount] of [
  ["Squads vault", vault, Number(arg("vault", "1000"))],
  ["Restricted executor", executor, Number(arg("executor", "300"))],
  ["Escrow recipient", escrow, 0],
]) {
  const ata = await getOrCreateAssociatedTokenAccount(connection, chair, mint, owner, true);
  if (amount > 0) await mintTo(connection, chair, mint, ata.address, chair, BigInt(Math.round(amount * 1e6)));
  console.log(`${label}: tUSDC account ${ata.address.toBase58()}${amount > 0 ? `, minted ${amount}` : ""}`);
}

const topUp = new Transaction();
for (const [owner, sol] of [[vault, 1], [executor, 0.5]]) {
  const bal = await connection.getBalance(owner);
  if (bal < sol * LAMPORTS_PER_SOL) {
    topUp.add(SystemProgram.transfer({ fromPubkey: chair.publicKey, toPubkey: owner, lamports: Math.round(sol * LAMPORTS_PER_SOL - bal) }));
  }
}
if (topUp.instructions.length) console.log(`SOL top-up: ${await sendAndConfirmTransaction(connection, topUp, [chair])}`);

console.log(`\nSet in .env.local:\nNEXT_PUBLIC_TEST_STABLECOIN_MINT=${mint.toBase58()}`);
