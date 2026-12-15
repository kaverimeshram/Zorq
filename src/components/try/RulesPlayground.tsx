"use client";

import { useState } from "react";
import type { PolicyEvaluationResult } from "@/types/domain";

export interface PlaygroundToken {
  mint: string;
  symbol: string;
  coingeckoId: string;
}

const BONK: PlaygroundToken = {
  mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  symbol: "BONK (not on the approved list)",
  coingeckoId: "bonk",
};

export function playgroundTokens(tokens: PlaygroundToken[]) {
  return tokens.some((t) => t.mint === BONK.mint) ? tokens : [...tokens, BONK];
}

export const OUTCOME: Record<PolicyEvaluationResult["decision"], { text: string; style: string }> = {
  ALLOWED: {
    text: "The agent may execute this alone, inside its on-chain spending limit.",
    style: "border-positive/50 bg-positive/10 text-positive",
  },
  REQUIRES_HUMAN_APPROVAL: {
    text: "The Chair must approve and sign this with their wallet.",
    style: "border-warning/50 bg-warning/10 text-warning",
  },
  REQUIRES_SECOND_APPROVAL: {
    text: "The Chair and a second signer must approve.",
    style: "border-warning/50 bg-warning/10 text-warning",
  },
  BLOCKED: {
    text: "Blocked. No vote can push this through.",
    style: "border-danger/50 bg-danger/10 text-danger",
  },
};

export function RulesPlayground({ tokens }: { tokens: PlaygroundToken[] }) {
  const options = playgroundTokens(tokens);
  const [mint, setMint] = useState(options[0]!.mint);
  const [amount, setAmount] = useState(40);
  const [result, setResult] = useState<PolicyEvaluationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function clearResult() {
    setResult(null);
    setError(null);
  }

  async function evaluate() {
    const token = options.find((t) => t.mint === mint);
    if (!token) return;
    setLoading(true);
    clearResult();
    try {
      const res = await fetch("/api/policy/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountUsd: amount, tokenAddress: token.mint, coingeckoId: token.coingeckoId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? `Request failed (${res.status})`);
      setResult(json.evaluation as PolicyEvaluationResult);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Rule check failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line k-surface p-5">
      <h2 className="font-display text-lg font-bold text-ink">2. Propose a trade and see who must sign</h2>
      <p className="mt-1 text-xs text-ink-2">
        Check the active policy against the live treasury and today&apos;s spending. Exposure and reserve limits
        can block a trade even with enough signers. This preview does not run a full agent review or move funds.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
        <select
          value={mint}
          disabled={loading}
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
        <label className="flex flex-1 items-center gap-2 text-ink-2">
          <input
            type="range"
            min={5}
            max={400}
            step={5}
            value={amount}
            disabled={loading}
            onChange={(e) => { setAmount(Number(e.target.value)); clearResult(); }}
            aria-label="Trade size in USD"
            className="min-w-[140px] flex-1 accent-current"
          />
          <span className="w-14 font-mono text-ink">${amount}</span>
        </label>
        <button
          type="button"
          onClick={() => void evaluate()}
          disabled={loading}
          className="rounded-lg border border-ember/40 bg-ember/15 px-4 py-2 font-semibold text-ember-ink hover:bg-ember/25 disabled:opacity-50"
        >
          {loading ? "Checking..." : "Check the rules"}
        </button>
      </div>

      {error ? <p role="alert" className="mt-3 text-xs text-danger">{error}</p> : null}

      {result ? (
        <div className="mt-4 space-y-3 text-xs">
          <div className={`rounded-lg border px-3 py-2 font-semibold ${OUTCOME[result.decision].style}`}>
            ${amount}: {OUTCOME[result.decision].text}
          </div>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {result.rules.map((r) => (
              <li key={r.rule} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-ink-2">{r.message}</span>
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${
                    r.passed ? "border-positive/50 text-positive" : "border-danger/50 text-danger"
                  }`}
                >
                  {r.passed ? "pass" : "fail"}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-ink-3">Policy v{result.policyVersion}. Plain code, no AI model decides this.</p>
        </div>
      ) : null}
    </section>
  );
}
