#!/usr/bin/env node
/**
 * Grants Klyro's autonomous executor an on-chain Squads v4 spending limit on the
 * treasury vault: at most --amount test stablecoin per --period, only to the
 * escrow recipient. Squads enforces the cap, so a leaked executor key can never
 * move more than that. Runs a config transaction (create -> propose -> approve ->
 * execute) signed by the Chair; works as-is for a threshold-1 multisig.
 *
 * Usage: node scripts/squads-add-spending-limit.mjs [--amount 25] [--period day]
 * Reads DEVNET_CHAIR_SECRET, NEXT_PUBLIC_MULTISIG_ADDRESS,
 * NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS, NEXT_PUBLIC_TEST_STABLECOIN_MINT and
 * DEVNET_ESCROW_RECIPIENT from .env.local (secrets are never printed).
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

const PERIODS = { onetime: 0, day: 1, week: 2, month: 3 };
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

const amountUi = Number(arg("amount", "25"));
const periodKey = String(arg("period", "day")).toLowerCase();
if (!(amountUi > 0)) throw new Error("--amount must be a positive number");
if (!(periodKey in PERIODS)) throw new Error(`--period must be one of ${Object.keys(PERIODS).join(", ")}`);

const rpcUrl = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const connection = new Connection(rpcUrl, "confirmed");
if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("RPC is not Solana Devnet; refusing.");

const chair = loadKeypair(need("DEVNET_CHAIR_SECRET"));
const multisigPda = new PublicKey(need("NEXT_PUBLIC_MULTISIG_ADDRESS"));
const executor = new PublicKey(need("NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS"));
const mint = new PublicKey(need("NEXT_PUBLIC_TEST_STABLECOIN_MINT"));
const escrow = new PublicKey(need("DEVNET_ESCROW_RECIPIENT"));

const mintInfo = await connection.getParsedAccountInfo(mint);
const decimals = mintInfo.value?.data?.parsed?.info?.decimals;
if (typeof decimals !== "number") throw new Error("Could not read stablecoin mint decimals");

const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
if (ms.threshold !== 1) throw new Error(`Multisig threshold is ${ms.threshold}; collect approvals in Squads instead.`);
const transactionIndex = BigInt(ms.transactionIndex.toString()) + 1n;

const createKey = Keypair.generate();
const [spendingLimitPda] = multisig.getSpendingLimitPda({ multisigPda, createKey: createKey.publicKey });
const amountRaw = BigInt(Math.round(amountUi * 10 ** decimals));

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
        period: PERIODS[periodKey],
        members: [executor],
        destinations: [escrow],
      },
    ],
    memo: `klyro: agent mandate ${amountUi}/${periodKey}`,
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

console.log(`\nSpending limit: ${spendingLimitPda.toBase58()} (${amountUi} per ${periodKey}, executor ${executor.toBase58()} -> ${escrow.toBase58()} only)`);
console.log(`Add to .env.local: SQUADS_SPENDING_LIMIT_ADDRESS=${spendingLimitPda.toBase58()}`);
