#!/usr/bin/env node
/**
 * Live end-to-end driver for the AI Investment Committee backend.
 * Signs real Ed25519 wallet-auth headers with the Devnet chair keypair
 * (loaded from .env.local DEVNET_CHAIR_SECRET) and exercises the real API.
 *
 * Usage: node scripts/live-e2e.mjs [scenario ...]
 *   scenarios: scan, deliberate, members, authneg, all (default)
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Keypair } from "@solana/web3.js";

// --- env loading -----------------------------------------------------------
for (const f of [".env.local", ".env"]) {
  const p = path.join(process.cwd(), f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const BASE = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3000";
const COMMITTEE_ID = "11111111-1111-4111-8111-111111111111"; // preview fallback id

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58decode(s) {
  const bytes = [];
  let zeros = 0;
  for (const c of s) {
    if (c === "1") { zeros++; continue; }
    const v = B58.indexOf(c);
    if (v < 0) throw new Error("bad base58");
    let n = 0;
    const carry = [];
    carry.push(v);
    for (let i = bytes.length - 1; i >= 0; i--) {
      n = bytes[i] * 58 + v;
      bytes[i] = n & 0xff;
      carry.unshift(n >> 8);
    }
    // simpler approach below
    break;
  }
  // robust decode:
  let num = 0n;
  for (const c of s) num = num * 58n + BigInt(B58.indexOf(c));
  let hex = num.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const body = Buffer.from(hex, "hex");
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

function loadKeypair(secretB58) {
  const raw = b58decode(secretB58);
  return Keypair.fromSecretKey(new Uint8Array(raw));
}

const chair = process.env.DEVNET_CHAIR_SECRET ? loadKeypair(process.env.DEVNET_CHAIR_SECRET) : null;
const signer = process.env.DEVNET_SIGNER_SECRET ? loadKeypair(process.env.DEVNET_SIGNER_SECRET) : null;

function edSign(priv, message) {
  const seed = priv.secretKey.slice(0, 32);
  const pub = priv.secretKey.slice(32);
  const jwk = {
    kty: "OKP",
    crv: "Ed25519",
    d: Buffer.from(seed).toString("base64url"),
    x: Buffer.from(pub).toString("base64url"),
  };
  const key = crypto.createPrivateKey({ key: jwk, format: "jwk" });
  return crypto.sign(null, Buffer.from(message, "utf8"), key).toString("base64");
}

function authHeaders(kp, action, targetId, rawBody, { nonce, timestamp, tamper } = {}) {
  const ts = timestamp ?? new Date().toISOString();
  const nn = nonce ?? crypto.randomUUID();
  const bodySha = crypto.createHash("sha256").update(rawBody ?? "", "utf8").digest("hex");
  const msg = `ai-investment-committee|${action}|${COMMITTEE_ID}|${targetId}|${ts}|${nn}|${bodySha}`;
  const sig = tamper
    ? edSign(tamper, msg)
    : edSign(kp, msg);
  return {
    "content-type": "application/json",
    "x-wallet-address": kp.publicKey.toBase58(),
    "x-wallet-signature": sig,
    "x-wallet-timestamp": ts,
    "x-wallet-nonce": nn,
  };
}

async function api(method, p, { body, kp, action, targetId, headers } = {}) {
  const rawBody = body === undefined ? "" : JSON.stringify(body);
  let h = { "content-type": "application/json" };
  if (headers) h = { ...h, ...headers };
  else if (kp) h = { ...h, ...authHeaders(kp, action, targetId ?? p.split("/").filter(Boolean).pop(), rawBody) };
  const res = await fetch(`${BASE}${p}`, { method, headers: h, body: method === "GET" ? undefined : rawBody });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

const log = (name, res) => {
  const s = JSON.stringify(res.body);
  console.log(`\n### ${name} -> HTTP ${res.status}`);
  console.log(s.slice(0, 3000));
  return res;
};

// --- scenarios ---------------------------------------------------------------
async function scenarioScan() {
  if (!chair) throw new Error("DEVNET_CHAIR_SECRET missing in .env.local");
  const res = await api("POST", "/api/opportunities/scan", {
    kp: chair, action: "SCAN_OPPORTUNITIES", targetId: COMMITTEE_ID,
    body: { maxCandidates: 3, promoteTopCandidate: true },
  });
  log("POST /api/opportunities/scan", res);
  return res.body?.promotedProposal?.id ?? res.body?.promotedProposal?.proposal?.id ?? null;
}

async function scenarioDeliberate(proposalId) {
  const res = await api("POST", `/api/proposals/${proposalId}/deliberate`, {
    kp: chair, action: "DELIBERATE_PROPOSAL", targetId: proposalId, body: {},
  });
  log("POST deliberate", res);
  return res;
}

async function scenarioMembers() {
  if (!chair || !signer) { console.log("chair/signer keys missing; skip"); return; }
  // add signer member
  const res = await api("POST", "/api/committee/members", {
    kp: chair, action: "MANAGE_MEMBER", targetId: signer.publicKey.toBase58(),
    body: { walletAddress: signer.publicKey.toBase58(), displayName: "Devnet Second Signer", role: "signer", isActive: true },
  });
  log("POST members (add signer)", res);
  // unauthorized: signer tries to add member (should 403)
  const res2 = await api("POST", "/api/committee/members", {
    kp: signer, action: "MANAGE_MEMBER", targetId: chair.publicKey.toBase58(),
    body: { walletAddress: chair.publicKey.toBase58(), displayName: "Usurper", role: "chair", isActive: true },
  });
  log("POST members (signer->chair, expect 403)", res2);
}

async function scenarioAuthNeg(proposalId) {
  if (!chair) return;
  // 1. missing headers
  log("unauth POST deliberate (no headers)", await api("POST", `/api/proposals/${proposalId}/deliberate`, { body: {} }));
  // 2. invalid signature
  log("bad signature", await api("POST", `/api/proposals/${proposalId}/deliberate`, {
    kp: chair, action: "DELIBERATE_PROPOSAL", targetId: proposalId, body: {}, tamper: signer ?? chair,
  }));
  // 3. replayed nonce: reuse same nonce twice
  const nonce = crypto.randomUUID();
  const body = {};
  const raw = JSON.stringify(body);
  const ts = new Date().toISOString();
  const bodySha = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
  const msg = `ai-investment-committee|DELIBERATE_PROPOSAL|${COMMITTEE_ID}|${proposalId}|${ts}|${nonce}|${bodySha}`;
  const sig = edSign(chair, msg);
  const h = {
    "content-type": "application/json",
    "x-wallet-address": chair.publicKey.toBase58(),
    "x-wallet-signature": sig,
    "x-wallet-timestamp": ts,
    "x-wallet-nonce": nonce,
  };
  log("first use of nonce", await api("POST", `/api/proposals/${proposalId}/deliberate`, { body, headers: h }));
  log("replayed nonce (expect 401)", await api("POST", `/api/proposals/${proposalId}/deliberate`, { body, headers: h }));
  // 4. body-substituted: sign body A, send body B
  const rawA = JSON.stringify({ forceRefresh: false });
  const rawB = JSON.stringify({ forceRefresh: true, proposedAmountUsd: 1 });
  const ts2 = new Date().toISOString();
  const nonce2 = crypto.randomUUID();
  const shaA = crypto.createHash("sha256").update(rawA, "utf8").digest("hex");
  const msgA = `ai-investment-committee|DELIBERATE_PROPOSAL|${COMMITTEE_ID}|${proposalId}|${ts2}|${nonce2}|${shaA}`;
  const sigA = edSign(chair, msgA);
  const res = await fetch(`${BASE}/api/proposals/${proposalId}/deliberate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-wallet-address": chair.publicKey.toBase58(),
      "x-wallet-signature": sigA,
      "x-wallet-timestamp": ts2,
      "x-wallet-nonce": nonce2,
    },
    body: rawB,
  });
  log("body-substituted (expect 401)", { status: res.status, body: await res.json().catch(() => null) });
}

async function scenarioReadEndpoints() {
  for (const p of ["/api/governance", "/api/audit?limit=5", "/api/agents/runs", "/api/proposals", "/api/transactions", "/api/committee", "/api/opportunities", "/api/reports", "/api/market/search?query=solana", "/api/market/tokens/solana", "/api/market/tokens/solana/history?days=7"]) {
    const res = await api("GET", p);
    console.log(`GET ${p} -> ${res.status} ${JSON.stringify(res.body).slice(0, 220)}`);
  }
}

const which = process.argv[2] ?? "all";
let proposalId = null;
if (which === "all" || which === "scan") proposalId = await scenarioScan();
if (proposalId && (which === "all" || which === "deliberate")) await scenarioDeliberate(proposalId);
if (which === "all" || which === "members") await scenarioMembers();
if (proposalId && (which === "all" || which === "authneg")) await scenarioAuthNeg(proposalId);
if (which === "all" || which === "read") await scenarioReadEndpoints();
