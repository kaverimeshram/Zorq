#!/usr/bin/env node
/**
 * Drives one proposal through the whole committee on Solana Devnet using the
 * real API: Chair bootstrap -> Scout scan -> Analyst/Risk/Treasurer
 * deliberation -> human vote -> prepare -> simulate -> sign -> execute.
 *
 * Usage: VERIFY_BASE_URL=http://127.0.0.1:3000 node scripts/devnet-full-flow.mjs [proposalId]
 * Reads DEVNET_CHAIR_SECRET / DEVNET_SIGNER_SECRET from .env.local (never printed).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Keypair, Transaction } from "@solana/web3.js";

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

const loadKeypair = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} missing in .env.local`);
  return Keypair.fromSecretKey(new Uint8Array(b58decode(v)));
};
const chair = loadKeypair("DEVNET_CHAIR_SECRET");
const signer = loadKeypair("DEVNET_SIGNER_SECRET");

function edSign(kp, message) {
  const key = crypto.createPrivateKey({
    key: {
      kty: "OKP",
      crv: "Ed25519",
      d: Buffer.from(kp.secretKey.slice(0, 32)).toString("base64url"),
      x: Buffer.from(kp.secretKey.slice(32)).toString("base64url"),
    },
    format: "jwk",
  });
  return crypto.sign(null, Buffer.from(message, "utf8"), key).toString("base64");
}

let committeeId = null;

async function api(method, p, { body, kp, action, targetId } = {}) {
  const rawBody = body === undefined ? "" : JSON.stringify(body);
  const headers = { "content-type": "application/json" };
  if (kp) {
    const ts = new Date().toISOString();
    const nonce = crypto.randomUUID();
    const bodySha = crypto.createHash("sha256").update(rawBody, "utf8").digest("hex");
    const msg = `ai-investment-committee|${action}|${committeeId}|${targetId}|${ts}|${nonce}|${bodySha}`;
    Object.assign(headers, {
      "x-wallet-address": kp.publicKey.toBase58(),
      "x-wallet-signature": edSign(kp, msg),
      "x-wallet-timestamp": ts,
      "x-wallet-nonce": nonce,
    });
  }
  const res = await fetch(`${BASE}${p}`, { method, headers, body: method === "GET" ? undefined : rawBody });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

const step = (name, res, pick = (b) => b) => {
  console.log(`\n### ${name} -> HTTP ${res.status}`);
  console.log(JSON.stringify(res.status >= 400 ? res.body : pick(res.body), null, 1).slice(0, 2500));
  return res;
};

async function main() {
  const gov = await api("GET", "/api/governance");
  committeeId = gov.body?.committee?.id ?? gov.body?.overview?.committee?.id;
  if (!committeeId) {
    const c = await api("GET", "/api/committee");
    committeeId = c.body?.committee?.id;
  }
  console.log("committee", committeeId);

  const members = (gov.body?.members ?? gov.body?.overview?.members ?? []);
  if (!members.some((m) => m.role === "chair" && m.isActive)) {
    step("bootstrap chair", await api("POST", "/api/committee/members", {
      kp: chair, action: "MANAGE_MEMBER", targetId: chair.publicKey.toBase58(),
      body: { walletAddress: chair.publicKey.toBase58(), displayName: "Devnet Chair", role: "chair", isActive: true },
    }));
    step("add signer", await api("POST", "/api/committee/members", {
      kp: chair, action: "MANAGE_MEMBER", targetId: signer.publicKey.toBase58(),
      body: { walletAddress: signer.publicKey.toBase58(), displayName: "Devnet Signer", role: "signer", isActive: true },
    }));
  }

  let proposalId = process.argv[2];
  if (!proposalId) {
    const scan = step("Scout scan", await api("POST", "/api/opportunities/scan", {
      kp: chair, action: "SCAN_OPPORTUNITIES", targetId: committeeId,
      body: { maxCandidates: 3, promoteTopCandidate: true, scope: process.env.SCOUT_SCOPE || "allowlist" },
    }), (b) => ({ candidates: (b.opportunities ?? b.candidates ?? []).map((o) => o.tokenSymbol ?? o.symbol), promoted: b.promotedProposal?.id ?? b.promotedProposal?.proposal?.id }));
    proposalId = scan.body?.promotedProposal?.id ?? scan.body?.promotedProposal?.proposal?.id;
    if (!proposalId) throw new Error("Scout did not promote a proposal");
  }
  console.log("proposal", proposalId);

  let bundle = (await api("GET", `/api/proposals/${proposalId}`)).body;
  let status = bundle?.proposal?.status ?? bundle?.status;
  if (!["awaiting_approval", "approved", "approved_auto", "executed"].includes(status)) {
    step("deliberate", await api("POST", `/api/proposals/${proposalId}/deliberate`, {
      kp: chair, action: "DELIBERATE_PROPOSAL", targetId: proposalId,
      body: process.env.AMOUNT_USD ? { proposedAmountUsd: Number(process.env.AMOUNT_USD) } : {},
    }), (b) => ({
      status: b.proposal?.status ?? b.status,
      analyst: b.analyst?.output?.recommendation ?? b.analystReport?.recommendation,
      risk: b.risk?.output?.decision ?? b.riskAssessment?.decision,
      policy: b.policyEvaluation?.decision,
    }));
    bundle = (await api("GET", `/api/proposals/${proposalId}`)).body;
    status = bundle?.proposal?.status ?? bundle?.status;
  }
  console.log("status after deliberation:", status);
  if (status !== "awaiting_approval" && status !== "approved" && status !== "approved_auto") return;

  if (status === "awaiting_approval") {
    step("Chair vote approve", await api("POST", `/api/proposals/${proposalId}/vote`, {
      kp: chair, action: "VOTE_PROPOSAL", targetId: proposalId,
      body: { decision: "approve", comment: "Chair approves within policy" },
    }), (b) => ({ status: b.proposal?.status ?? b.status, approval: b.approvalRequest?.status }));
    bundle = (await api("GET", `/api/proposals/${proposalId}`)).body;
    status = bundle?.proposal?.status ?? bundle?.status;
    if (status === "awaiting_approval") {
      step("Signer vote approve", await api("POST", `/api/proposals/${proposalId}/vote`, {
        kp: signer, action: "VOTE_PROPOSAL", targetId: proposalId,
        body: { decision: "approve", comment: "Second signer approves" },
      }), (b) => ({ status: b.proposal?.status ?? b.status }));
    }
  }

  // A 2-of-2 Squads vault needs two rounds: Chair creates+approves, then the Signer approves+executes.
  for (const [who, kp] of [["Chair", chair], ["Signer", signer]]) {
    const prep = step(`prepare-tx (${who})`, await api("POST", `/api/proposals/${proposalId}/prepare-tx`, {
      kp, action: "PREPARE_TX", targetId: proposalId, body: { network: "devnet", feePayer: kp.publicKey.toBase58() },
    }), (b) => ({ ...b, transaction: { ...(b.transaction ?? {}), preparedTxBase64: undefined }, serializedTxBase64: undefined }));
    const tx = prep.body?.transaction;
    if (!tx?.id) return;

    step(`simulate-tx (${who})`, await api("POST", `/api/proposals/${proposalId}/simulate-tx`, {
      kp, action: "SIMULATE_TX", targetId: tx.id, body: { transactionId: tx.id },
    }));

    const body = { transactionId: tx.id, network: "devnet" };
    if (tx.executionMode !== "restricted_auto") {
      const unsigned = prep.body.serializedTxBase64 ?? tx.preparedTxBase64;
      const t = Transaction.from(Buffer.from(unsigned, "base64"));
      t.partialSign(kp);
      body.signedTxBase64 = t.serialize().toString("base64");
    }
    const exec = step(`execute (${who})`, await api("POST", `/api/proposals/${proposalId}/execute`, {
      kp, action: "EXECUTE_TX", targetId: tx.id, body,
    }), (b) => ({ signature: b.signature, explorerUrl: b.explorerUrl, squadsTxStatus: b.transaction?.squadsTxStatus, status: b.transaction?.status }));
    if (exec.body?.transaction?.squadsTxStatus !== "awaiting_second_approval") break;
  }
  step("audit", await api("GET", "/api/audit?limit=3"), (b) => ({ chainValid: b.chainValid, latest: (b.events ?? []).slice(0, 3).map((e) => e.eventType ?? e.action) }));
}

main().catch((e) => { console.error(e); process.exit(1); });
