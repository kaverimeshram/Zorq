#!/usr/bin/env node
/**
 * Devnet-only bootstrap: generates fresh committee keypairs, requests Devnet
 * airdrops, and writes .env.local. All keys are throwaway Devnet identities;
 * never reuse these secrets anywhere else.
 */
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";

const RPC = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const OUT = path.join(process.cwd(), ".env.local");

function loadExistingEnvLocal() {
  if (!fs.existsSync(OUT)) return {};
  const out = {};
  for (const line of fs.readFileSync(OUT, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

// Minimal base58 encode for secret keys
const B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58encode(buf) {
  const digits = [0];
  for (const byte of buf) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let str = "";
  for (const d of digits) str = B58_ALPHABET[d] + str;
  for (const byte of buf) {
    if (byte === 0) str = "1" + str;
    else break;
  }
  return str;
}

async function airdrop(connection, pubkey, sol) {
  const sig = await connection.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
  const latest = await connection.getLatestBlockhash("confirmed");
  await connection.confirmTransaction(
    { signature: sig, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight },
    "confirmed"
  );
  return sig;
}

const existing = loadExistingEnvLocal();
const connection = new Connection(RPC, "confirmed");

const chair = existing.CHAIR_KEYPAIR_SECRET
  ? null
  : Keypair.generate();
const signer = Keypair.generate();
const executor = Keypair.generate();
const vault = Keypair.generate();
const escrow = Keypair.generate();

const chairPub = existing.BOOTSTRAP_CHAIR_WALLET || chair.publicKey.toBase58();

console.log("Chair wallet:      ", chairPub);
console.log("Signer wallet:     ", signer.publicKey.toBase58());
console.log("Executor wallet:   ", executor.publicKey.toBase58());
console.log("Treasury vault:    ", vault.publicKey.toBase58());
console.log("Escrow recipient:  ", escrow.publicKey.toBase58());

// Fund vault (2 SOL) and executor (1 SOL); retry airdrops a few times
for (const [kp, sol, label] of [
  [vault, 2, "vault"],
  [executor, 1, "executor"],
  [escrow, 1, "escrow"],
]) {
  let ok = false;
  for (let i = 0; i < 4 && !ok; i++) {
    try {
      await airdrop(connection, kp.publicKey, sol);
      ok = true;
      console.log(`Airdrop ${sol} SOL -> ${label}: confirmed`);
    } catch (err) {
      console.log(`Airdrop ${label} attempt ${i + 1} failed:`, err.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  if (!ok) console.log(`WARN: ${label} airdrop failed; fund manually on Devnet`);
}

const env = {
  NEXT_PUBLIC_SOLANA_NETWORK: "devnet",
  NEXT_PUBLIC_SOLANA_RPC_URL: RPC,
  SOLANA_RPC_URL: RPC,
  NEXT_PUBLIC_COMMITTEE_NAME: "Devnet Alpha Committee",
  NEXT_PUBLIC_TREASURY_VAULT_ADDRESS: vault.publicKey.toBase58(),
  NEXT_PUBLIC_MULTISIG_ADDRESS: "",
  NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS: executor.publicKey.toBase58(),
  NEXT_PUBLIC_TEST_STABLECOIN_MINT: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  DEVNET_SMALL_EXECUTOR_SECRET: base58encode(executor.secretKey),
  DEVNET_ESCROW_RECIPIENT: escrow.publicKey.toBase58(),
  BOOTSTRAP_CHAIR_WALLET: chairPub,
  COINGECKO_API_BASE_URL: "https://api.coingecko.com/api/v3",
  COINGECKO_IS_PRO: "false",
  COMMITTEE_LLM_MODE: "auto",
  // Second signer keypair (devnet only) for committee scripts
  DEVNET_SIGNER_SECRET: base58encode(signer.secretKey),
  // Chair keypair secret only if we generated it this run
  ...(chair ? { DEVNET_CHAIR_SECRET: base58encode(chair.secretKey) } : {}),
};

const lines = Object.entries(env).map(([k, v]) => `${k}=${v}`);
fs.writeFileSync(OUT, lines.join("\n") + "\n", { mode: 0o600 });
console.log(`\nWrote ${OUT} (mode 600). Add OPENAI/ANTHROPIC/GEMINI + SUPABASE_* keys to enable those integrations.`);
