#!/usr/bin/env node
/**
 * Moves the Klyro treasury multisig to 2-of-2 and gives the Chair an on-chain
 * daily cap, so every tier of the mandate is enforced by Squads itself:
 *   - agent: its own spending limit (scripts/squads-add-spending-limit.mjs)
 *   - Chair alone: up to --chair-amount per day, escrow only (new spending limit)
 *   - anything bigger: both members must approve the vault transaction (threshold 2)
 * One config transaction (create -> propose -> approve -> execute) signed by the
 * Chair while the threshold is still 1.
 *
 * Usage: node scripts/squads-two-of-two.mjs [--chair-amount 100]
 * Reads DEVNET_CHAIR_SECRET, NEXT_PUBLIC_MULTISIG_ADDRESS, BOOTSTRAP_CHAIR_WALLET,
 * NEXT_PUBLIC_TEST_STABLECOIN_MINT and DEVNET_ESCROW_RECIPIENT from .env.local.
 */
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";

for (const f of [".env.local", ".env"]) {
  const p = path.join(process.cwd(), f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const need = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} missing in .env.local`);
  return v;
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58decode(s) {
  let zeros = 0;
  while (s[zeros] === "1") zeros++;
  let num = 0n;
  for (const c of s) {
    const v = B58.indexOf(c);
    if (v < 0) throw new Error("bad base58");
    num = num * 58n + BigInt(v);
  }
  let hex = num.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  return Buffer.concat([Buffer.alloc(zeros), num === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex")]);
}
const loadKeypair = (v) =>
  Keypair.fromSecretKey(new Uint8Array(v.startsWith("[") ? JSON.parse(v) : b58decode(v)));

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const chairAmountUi = Number(arg("chair-amount", "100"));
if (!(chairAmountUi > 0)) throw new Error("--chair-amount must be a positive number");

const rpcUrl = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const connection = new Connection(rpcUrl, "confirmed");
if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("RPC is not Solana Devnet; refusing.");

const chair = loadKeypair(need("DEVNET_CHAIR_SECRET"));
const multisigPda = new PublicKey(need("NEXT_PUBLIC_MULTISIG_ADDRESS"));
const mint = new PublicKey(need("NEXT_PUBLIC_TEST_STABLECOIN_MINT"));
const escrow = new PublicKey(need("DEVNET_ESCROW_RECIPIENT"));

const mintInfo = await connection.getParsedAccountInfo(mint);
const decimals = mintInfo.value?.data?.parsed?.info?.decimals;
if (typeof decimals !== "number") throw new Error("Could not read stablecoin mint decimals");

const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
if (ms.threshold !== 1) throw new Error(`Multisig threshold is already ${ms.threshold}; nothing to do.`);
const voters = ms.members.filter((m) => (m.permissions.mask & 2) === 2);
if (voters.length < 2) throw new Error("Need at least two voting members before moving to 2-of-2.");
if (!ms.members.some((m) => m.key.equals(chair.publicKey))) throw new Error("Chair is not a multisig member.");
const transactionIndex = BigInt(ms.transactionIndex.toString()) + 1n;

const createKey = Keypair.generate();
const [spendingLimitPda] = multisig.getSpendingLimitPda({ multisigPda, createKey: createKey.publicKey });
const amountRaw = BigInt(Math.round(chairAmountUi * 10 ** decimals));

const confirm = async (label, sig) => {
  await connection.confirmTransaction(sig, "confirmed");
  console.log(`${label}: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
};

await confirm(
  "config transaction",
  await multisig.rpc.configTransactionCreate({
    connection,
    feePayer: chair,
    multisigPda,
    transactionIndex,
    creator: chair.publicKey,
    actions: [
      {
        __kind: "AddSpendingLimit",
        createKey: createKey.publicKey,
        vaultIndex: 0,
        mint,
        amount: amountRaw,
        period: 1,
        members: [chair.publicKey],
        destinations: [escrow],
      },
      { __kind: "ChangeThreshold", newThreshold: 2 },
    ],
    memo: `klyro: 2-of-2 + chair mandate ${chairAmountUi}/day`,
  })
);
await confirm(
  "proposal",
  await multisig.rpc.proposalCreate({ connection, feePayer: chair, multisigPda, transactionIndex, creator: chair })
);
await confirm(
  "approval",
  await multisig.rpc.proposalApprove({ connection, feePayer: chair, multisigPda, transactionIndex, member: chair })
);
await confirm(
  "execution",
  await multisig.rpc.configTransactionExecute({
    connection,
    feePayer: chair,
    multisigPda,
    transactionIndex,
    member: chair,
    rentPayer: chair,
    spendingLimits: [spendingLimitPda],
  })
);

const after = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
console.log(`\nThreshold now ${after.threshold}/${after.members.length}.`);
console.log(`Chair spending limit: ${spendingLimitPda.toBase58()} (${chairAmountUi}/day, escrow only)`);
console.log(`Add to .env.local: SQUADS_CHAIR_SPENDING_LIMIT_ADDRESS=${spendingLimitPda.toBase58()}`);
