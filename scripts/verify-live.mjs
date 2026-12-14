#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  for (const filename of [".env.local", ".env"]) {
    const full = path.join(process.cwd(), filename);
    if (!fs.existsSync(full)) continue;
    const raw = fs.readFileSync(full, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
      }
    }
  }
}

loadEnvLocal();

const baseUrl = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3000";
const requiredKeys = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_TREASURY_VAULT_ADDRESS",
  "NEXT_PUBLIC_MULTISIG_ADDRESS",
];

console.log("=== AI Investment Committee Live Verification ===");
console.log("Target Server:", baseUrl);
for (const key of requiredKeys) {
  console.log(`Env ${key}: ${process.env[key]?.trim() ? "SET" : "MISSING"}`);
}

async function checkEndpoint(endpointPath) {
  try {
    const res = await fetch(`${baseUrl}${endpointPath}`, { cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    console.log(`[GET ${endpointPath}] HTTP ${res.status}`, JSON.stringify(body).slice(0, 260));
    return res.ok;
  } catch (err) {
    console.log(
      `[GET ${endpointPath}] UNREACHABLE:`,
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
}

await checkEndpoint("/api/health");
await checkEndpoint("/api/treasury");
await checkEndpoint("/api/governance");
await checkEndpoint("/api/market/listings?perPage=3");
await checkEndpoint("/api/audit?limit=5");
