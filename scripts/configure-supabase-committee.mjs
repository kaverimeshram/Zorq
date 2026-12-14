#!/usr/bin/env node
/**
 * Points the seeded Supabase committee at your real Devnet accounts.
 *
 * supabase/seed.sql creates the committee with placeholder addresses and
 * placeholder members. This script (service role, server-side only):
 *  - sets treasury vault, Squads multisig, restricted executor and stablecoin mint from .env.local
 *  - swaps the seeded stablecoin mint in approved tokens for NEXT_PUBLIC_TEST_STABLECOIN_MINT
 *  - removes the placeholder members so the first Chair registers through
 *    BOOTSTRAP_CHAIR_WALLET with a wallet signature
 *
 * Usage: node scripts/configure-supabase-committee.mjs
 */
import fs from "node:fs";
import path from "node:path";

const env = { ...process.env };
for (const f of [".env.local", ".env"]) {
  const p = path.join(process.cwd(), f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].trim();
  }
}

const COMMITTEE_ID = "11111111-1111-4111-8111-111111111111";
const SEEDED_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const PLACEHOLDER_WALLETS = ["ChairDevnetBootstrap11111111111111111111111", "SignerDevnetBootstrap1111111111111111111111"];

const base = env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!base || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
for (const name of ["NEXT_PUBLIC_TREASURY_VAULT_ADDRESS", "NEXT_PUBLIC_MULTISIG_ADDRESS", "NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS", "NEXT_PUBLIC_TEST_STABLECOIN_MINT"]) {
  if (!env[name]) throw new Error(`${name} is required in .env.local`);
}

async function rest(method, p, body) {
  const res = await fetch(`${base}/rest/v1/${p}`, {
    method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const [committee] = await rest("PATCH", `committees?id=eq.${COMMITTEE_ID}`, {
  treasury_address: env.NEXT_PUBLIC_TREASURY_VAULT_ADDRESS,
  multisig_address: env.NEXT_PUBLIC_MULTISIG_ADDRESS,
  restricted_executor_address: env.NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS,
  base_stablecoin_mint: env.NEXT_PUBLIC_TEST_STABLECOIN_MINT,
});
if (!committee) throw new Error("Seeded committee not found; apply supabase/seed.sql first");
console.log(`Committee ${committee.id}: vault ${committee.treasury_address}, multisig ${committee.multisig_address}`);

const policies = await rest("GET", `treasury_policies?committee_id=eq.${COMMITTEE_ID}&select=id,version,approved_tokens`);
for (const policy of policies) {
  const tokens = (policy.approved_tokens ?? []).map((t) => (t.mint === SEEDED_MINT ? { ...t, mint: env.NEXT_PUBLIC_TEST_STABLECOIN_MINT } : t));
  await rest("PATCH", `treasury_policies?id=eq.${policy.id}`, { approved_tokens: tokens });
  console.log(`Policy v${policy.version}: approved tokens ${tokens.map((t) => t.symbol).join(", ")}`);
}

const removed = await rest("DELETE", `members?committee_id=eq.${COMMITTEE_ID}&wallet_address=in.(${PLACEHOLDER_WALLETS.join(",")})`);
console.log(`Removed ${removed?.length ?? 0} placeholder member(s). Register the first Chair from BOOTSTRAP_CHAIR_WALLET in the app.`);
