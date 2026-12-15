"use client";

import { useEffect, useState } from "react";
import { ExternalLink, KeyRound } from "lucide-react";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { base64ToUint8, uint8ToBase64 } from "@/lib/auth/client-sign";
import { buildSandboxVoteMessage, type SandboxDecision } from "@/lib/sandbox/message";
import { playgroundTokens, OUTCOME, type PlaygroundToken } from "@/components/try/RulesPlayground";
import type { PolicyEvaluationResult } from "@/types/domain";

const STORAGE_KEY = "zorq-judge-demo-wallet";

interface VoteResult {
  evaluation: PolicyEvaluationResult;
  symbol: string;
  voteTx: { signature: string; explorerUrl: string } | null;
  squads: { status: "refused" | "accepted" | "unavailable"; reason: string; threshold: number | null; memberCount: number | null } | null;
  onchainNote: string | null;
}

export function JudgeSandbox({ tokens, realTxUrl }: { tokens: PlaygroundToken[]; realTxUrl: string | null }) {
  const options = playgroundTokens(tokens);
  const [wallet, setWallet] = useState<Keypair | null>(null);
  const [mint, setMint] = useState(options[0]!.mint);
  const [amount, setAmount] = useState(40);
  const [busy, setBusy] = useState<SandboxDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ decision: SandboxDecision; data: VoteResult } | null>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setWallet(Keypair.fromSecretKey(base64ToUint8(saved)));
      } catch {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    }
  }, []);

  function clearResult() {
    setResult(null);
    setError(null);
  }

  function createWallet() {
    const kp = Keypair.generate();
    sessionStorage.setItem(STORAGE_KEY, uint8ToBase64(kp.secretKey));
    setWallet(kp);
    clearResult();
  }

  async function vote(decision: SandboxDecision) {
    if (!wallet) return;
    const token = options.find((t) => t.mint === mint);
    if (!token) return;
    setBusy(decision);
    clearResult();
    try {
      const fields = {
        walletAddress: wallet.publicKey.toBase58(),
        decision,
        amountUsd: amount,
        tokenAddress: token.mint,
        timestamp: new Date().toISOString(),
        nonce: crypto.randomUUID(),
      };
      const message = buildSandboxVoteMessage(fields);
      const signature = ed25519.sign(new TextEncoder().encode(message), wallet.secretKey.slice(0, 32));
      const res = await fetch("/api/sandbox/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, coingeckoId: token.coingeckoId, signature: uint8ToBase64(signature) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? `Request failed (${res.status})`);
      setResult({ decision, data: json as VoteResult });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vote failed");
    } finally {
      setBusy(null);
    }
  }

  const address = wallet?.publicKey.toBase58() ?? null;
  const outcome = result ? OUTCOME[result.data.evaluation.decision] : null;

  return (
    <section className="rounded-2xl border border-line k-surface p-5">
      <h2 className="font-display text-lg font-bold text-ink">3. Sign a vote with a demo wallet</h2>
      <p className="mt-1 text-xs text-ink-2">
        Get a throwaway wallet that lives only in this browser tab. Sign a vote on a trade: Zorq checks your signature,
        runs the rules and records the vote on Solana Devnet. An approve vote also simulates a Squads proposal.
        This wallet is not a committee member. No funds move.
      </p>

      {!address ? (
        <button
          type="button"
          onClick={createWallet}
          className="mt-3 inline-flex items-center gap-2 rounded-lg border border-ember/40 bg-ember/15 px-4 py-2 text-xs font-semibold text-ember-ink hover:bg-ember/25"
        >
          <KeyRound size={14} aria-hidden="true" /> Create my demo wallet
        </button>
      ) : (
        <div className="mt-3 space-y-3 text-xs">
          <p className="text-ink-2">
            Your demo wallet: <span className="break-all font-mono text-ink">{address}</span>{" "}
            <button type="button" disabled={busy !== null} onClick={createWallet} className="ml-1 underline hover:text-ink">
              new wallet
            </button>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={mint}
              disabled={busy !== null}
              onChange={(e) => { setMint(e.target.value); clearResult(); }}
              aria-label="Token"
              className="rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 text-ink"
            >
              {options.map((t) => (
                <option key={t.mint} value={t.mint}>
                  {t.symbol}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-ink-2">
              $
              <input
                type="number"
                min={1}
                max={100000}
                value={amount}
                disabled={busy !== null}
                onChange={(e) => { setAmount(Number(e.target.value)); clearResult(); }}
                aria-label="Trade size in USD"
                className="w-24 rounded-lg border border-line-strong bg-sunk/60 px-2 py-2 font-mono text-ink"
              />
            </label>
            <button
              type="button"
              disabled={busy !== null || !(amount > 0)}
              onClick={() => void vote("approve")}
              className="rounded-lg border border-positive/50 bg-positive/10 px-4 py-2 font-semibold text-positive hover:bg-positive/20 disabled:opacity-50"
            >
              {busy === "approve" ? "Signing…" : "Sign: approve"}
            </button>
            <button
              type="button"
              disabled={busy !== null || !(amount > 0)}
              onClick={() => void vote("reject")}
              className="rounded-lg border border-line-strong px-4 py-2 font-semibold text-ink-2 hover:text-ink disabled:opacity-50"
            >
              {busy === "reject" ? "Signing…" : "Sign: reject"}
            </button>
          </div>
        </div>
      )}

      {error ? <p className="mt-3 text-xs text-danger">{error}</p> : null}

      {result && outcome ? (
        <ol className="mt-4 space-y-2 text-xs">
          <li className="rounded-xl border border-line bg-sunk/50 p-3">
            <span className="font-semibold text-ink">Your signature checked out.</span>{" "}
            <span className="text-ink-2">
              Zorq verified that your wallet signed &quot;{result.decision} ${amount} {result.data.symbol}&quot;.
            </span>
          </li>
          <li className={`rounded-xl border p-3 ${outcome.style}`}>
            <span className="font-semibold">Rules: {result.data.evaluation.decision.replaceAll("_", " ").toLowerCase()}.</span>{" "}
            {outcome.text}
          </li>
          <li className="rounded-xl border border-line bg-sunk/50 p-3">
            {result.data.voteTx ? (
              <>
                <span className="font-semibold text-ink">Your vote is on Solana.</span>{" "}
                <span className="text-ink-2">
                  Solana itself verified your wallet&apos;s signature inside the transaction (Ed25519 program).{" "}
                </span>
                <a
                  href={result.data.voteTx.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-ember-ink underline"
                >
                  View on explorer <ExternalLink size={12} aria-hidden="true" />
                </a>
              </>
            ) : (
              <span className="text-ink-2">{result.data.onchainNote}</span>
            )}
          </li>
          {result.data.squads ? (
            <li
              className={`rounded-xl border p-3 ${
                result.data.squads.status === "refused"
                  ? "border-positive/50 bg-positive/10 text-positive"
                  : "border-line bg-sunk/50 text-ink-2"
              }`}
            >
              {result.data.squads.status === "refused" ? (
                <>
                  <span className="font-semibold">Squads refused your wallet.</span> The proposal simulation used the
                  treasury multisig ({result.data.squads.memberCount} members, {result.data.squads.threshold} must sign).
                  Solana answered: &quot;{result.data.squads.reason}&quot;.
                </>
              ) : (
                <>Squads check: {result.data.squads.reason}</>
              )}
              {realTxUrl ? (
                <>
                  {" "}
                  <a href={realTxUrl} target="_blank" rel="noreferrer" className="underline">
                    Compare a confirmed Devnet transfer
                  </a>
                  .
                </>
              ) : null}
            </li>
          ) : null}
        </ol>
      ) : null}
    </section>
  );
}
