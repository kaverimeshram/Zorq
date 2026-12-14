#!/usr/bin/env node
/**
 * Triggers one Autopilot cycle (Scout -> Analyst -> Risk -> Treasurer -> policy ->
 * execute only inside the agent mandate) through the real API, signed by the Chair.
 *
 * Usage: VERIFY_BASE_URL=http://127.0.0.1:3000 node scripts/run-autopilot.mjs [--enable-mandate]
 * --enable-mandate publishes a new policy version with autoExecutionEnabled=true first.
 * Reads DEVNET_CHAIR_SECRET from .env.local (never printed).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Keypair } from "@solana/web3.js";

for (const f of [".env.local", ".env"]) {
  const p = path.join(process.cwd(), f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const BASE = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3000";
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
if (!process.env.DEVNET_CHAIR_SECRET) throw new Error("DEVNET_CHAIR_SECRET missing in .env.local");
const chair = Keypair.fromSecretKey(new Uint8Array(b58decode(process.env.DEVNET_CHAIR_SECRET)));

function edSign(message) {
  const key = crypto.createPrivateKey({
    key: {
      kty: "OKP",
      crv: "Ed25519",
      d: Buffer.from(chair.secretKey.slice(0, 32)).toString("base64url"),
      x: Buffer.from(chair.secretKey.slice(32)).toString("base64url"),
    },
    format: "jwk",
  });
  return crypto.sign(null, Buffer.from(message, "utf8"), key).toString("base64");
}

let committeeId = null;
async function api(method, p, { body, action } = {}) {
  const rawBody = body === undefined ? "" : JSON.stringify(body);
  const headers = { "content-type": "application/json" };
  if (action) {
    const ts = new Date().toISOString();
    const nonce = crypto.randomUUID();
    const bodySha = crypto.createHash("sha256").update(rawBody, "utf8").digest("hex");
    Object.assign(headers, {
      "x-wallet-address": chair.publicKey.toBase58(),
      "x-wallet-signature": edSign(`ai-investment-committee|${action}|${committeeId}|${committeeId}|${ts}|${nonce}|${bodySha}`),
      "x-wallet-timestamp": ts,
      "x-wallet-nonce": nonce,
    });
  }
  const res = await fetch(`${BASE}${p}`, { method, headers, body: method === "GET" ? undefined : rawBody });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  if (res.status >= 400) throw new Error(`${method} ${p} -> ${res.status}: ${JSON.stringify(json).slice(0, 600)}`);
  return json;
}

const overview = await api("GET", "/api/committee");
committeeId = overview.committee?.id ?? overview.overview?.committee?.id;
if (!committeeId) throw new Error("Could not read committee id");

if (process.argv.includes("--enable-mandate")) {
  const p = overview.activePolicy ?? overview.overview?.activePolicy;
  if (!p) throw new Error("Could not read the active policy");
  const published = await api("POST", "/api/policies", {
    action: "UPDATE_POLICY",
    body: {
      maxTradeSizeUsd: p.maxTradeSizeUsd,
      maxSingleTradePct: p.maxSingleTradePct,
      maxTokenExposurePct: p.maxTokenExposurePct,
      minStablecoinReserveUsd: p.minStablecoinReserveUsd,
      minLiquidityUsd: p.minLiquidityUsd,
      maxSlippageBps: p.maxSlippageBps,
      maxPriceAgeSeconds: p.maxPriceAgeSeconds,
      dailySpendingLimitUsd: p.dailySpendingLimitUsd,
      smallAutoLimitUsd: p.smallAutoLimitUsd,
      mediumChairLimitUsd: p.mediumChairLimitUsd,
      autoExecutionEnabled: true,
      approvedTokens: p.approvedTokens,
      approvedRoutes: p.approvedRoutes,
      changeReason: "Enable the agent mandate: autonomous execution up to the small-trade limit.",
    },
  });
  console.log(`policy v${published.policy?.version}: autoExecutionEnabled=true, auto limit $${published.policy?.smallAutoLimitUsd}`);
}

const { run } = await api("POST", "/api/agents/autopilot", { action: "RUN_AUTOPILOT", body: {} });
console.log(JSON.stringify(run, null, 2));
