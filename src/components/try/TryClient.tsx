"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, Search } from "lucide-react";
import { TxReceipt } from "@/components/transactions/TxReceipt";
import { JudgeSandbox } from "@/components/try/JudgeSandbox";
import { RulesPlayground, type PlaygroundToken } from "@/components/try/RulesPlayground";
import type { AutopilotRunResult } from "@/lib/agents/autopilot";
import type { TransactionSummary } from "@/types/domain";

type Verdict = "pass" | "caution" | "block" | "unknown";

interface TokenCheck {
  address: string;
  name: string | null;
  symbol: string | null;
  summary: { priceUsd: number | null; liquidityUsd: number | null; holderCount: number | null };
  checks: { label: string; verdict: Verdict; detail: string }[];
  verdict: Verdict;
  source: { provider: string; endpoints: string[]; fetchedAt: string };
}

const EXAMPLES = [
  { label: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { label: "JUP", address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { label: "WIF", address: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
];

const VERDICT_STYLE: Record<Verdict, string> = {
  pass: "border-positive/50 bg-positive/10 text-positive",
  caution: "border-warning/50 bg-warning/10 text-warning",
  block: "border-danger/50 bg-danger/10 text-danger",
  unknown: "border-line-strong bg-sunk text-ink-2",
};

const VERDICT_TEXT: Record<Verdict, string> = {
  pass: "No flags in these checks. This is not a trade approval.",
  caution: "Review the warnings below before proposing a trade.",
  block: "A major risk flag needs review.",
  unknown: "Incomplete data. More research is needed.",
};

const STEPS = [
  ["Scout", "Scans live CoinGecko markets and Solana pools for ideas."],
  ["Analyst", "Writes the case for buying, citing every number."],
  ["Risk", "Argues against it using liquidity, holders and security flags."],
  ["Rules", "Code checks size, daily limit and reserve. No AI here."],
  ["Signers", "The Chair or both signers approve trades outside the agent’s mandate."],
  ["Squads vault", "Solana multisig moves the funds. You can verify it on-chain."],
];

const usd = (n: number | null) =>
  n === null ? "n/a" : `$${n >= 1 ? Math.round(n).toLocaleString("en-US") : n.toPrecision(3)}`;

export function TryClient({
  preview,
  latestTransaction,
  runs,
  mandate,
  approvedTokens,
}: {
  preview: boolean;
  latestTransaction: TransactionSummary | null;
  runs: AutopilotRunResult[];
  mandate: { autoExecutionEnabled: boolean; smallAutoLimitUsd: number; mediumChairLimitUsd: number; maxTradeSizeUsd: number };
  approvedTokens: PlaygroundToken[];
}) {
  const [address, setAddress] = useState(EXAMPLES[0]!.address);
  const [result, setResult] = useState<TokenCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function check(target: string) {
    setAddress(target);
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(`/api/tokens/check?address=${encodeURIComponent(target)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? `Request failed (${res.status})`);
      setResult(json as TokenCheck);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Token check failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="k-h1 text-ink">Try Zorq</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-2">
          Zorq is a treasury agent for Solana teams. AI agents find and research trades with live CoinGecko data,
          fixed rules decide what needs a human, and a Squads multisig vault moves the money. Five things to try,
          no wallet needed.
        </p>
        {preview && (
          <p role="status" className="mt-2 text-sm text-warning">
            Preview mode: no saved committee is connected. Policy settings and transaction history here
            do not reflect the hosted demo.
          </p>
        )}
      </header>

      <section className="rounded-2xl border border-line k-surface p-5">
        <h2 className="font-display text-lg font-bold text-ink">How one trade idea flows</h2>
        <ol className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="rounded-xl border border-line bg-sunk/50 p-3 text-xs">
              <span className="font-mono text-ember-ink">{i + 1}</span>{" "}
              <span className="font-semibold text-ink">{title}</span>
              <p className="mt-1 text-ink-2">{text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-ink-2">
          {mandate.autoExecutionEnabled
            ? `Autopilot can execute eligible trades up to $${mandate.smallAutoLimitUsd}.`
            : "Autopilot is off. Every trade needs human approval."}{" "}
          For trades that pass all other checks and need approval, the Chair signs up to ${mandate.mediumChairLimitUsd}.
          Larger trades need two signers. The maximum trade size is ${mandate.maxTradeSizeUsd}.
        </p>
      </section>

      <section className="rounded-2xl border border-line k-surface p-5">
        <h2 className="font-display text-lg font-bold text-ink">1. Check any Solana token like the Risk agent does</h2>
        <p className="mt-1 text-xs text-ink-2">
          Paste a mint address to see CoinGecko liquidity, holder concentration and token flags.
          A full Risk review also considers trade size and market history.
        </p>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void check(address.trim());
          }}
        >
          <input
            value={address}
            disabled={loading}
            onChange={(e) => {
              setAddress(e.target.value);
              setResult(null);
              setError(null);
            }}
            aria-label="Solana token mint address"
            className="min-w-0 flex-1 rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-xs text-ink focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-ember/40 bg-ember/15 px-4 py-2 text-xs font-semibold text-ember-ink hover:bg-ember/25 disabled:opacity-50"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            {loading ? "Checking..." : "Check token"}
          </button>
        </form>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className="text-ink-3">Examples:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              disabled={loading}
              onClick={() => void check(ex.address)}
              className="rounded-md border border-line px-2 py-0.5 text-ink-2 hover:text-ink"
            >
              {ex.label}
            </button>
          ))}
        </div>

        {error ? <p role="alert" className="mt-3 text-xs text-danger">{error}</p> : null}

        {result ? (
          <div className="mt-4 space-y-3 text-xs">
            <div className={`rounded-lg border px-3 py-2 font-semibold ${VERDICT_STYLE[result.verdict]}`}>
              {result.name ?? "Token"} {result.symbol ? `(${result.symbol.toUpperCase()})` : ""}:{" "}
              {VERDICT_TEXT[result.verdict]}
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <p className="rounded-lg border border-line bg-sunk/50 p-2">Price {usd(result.summary.priceUsd)}</p>
              <p className="rounded-lg border border-line bg-sunk/50 p-2">
                DEX liquidity {usd(result.summary.liquidityUsd)}
              </p>
              <p className="rounded-lg border border-line bg-sunk/50 p-2">
                Holders {result.summary.holderCount?.toLocaleString("en-US") ?? "n/a"}
              </p>
            </div>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {result.checks.map((c) => (
                <li key={c.label} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="text-ink">{c.label}</span>
                  <span className="text-right text-ink-2">{c.detail}</span>
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${VERDICT_STYLE[c.verdict]}`}>
                    {c.verdict}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-ink-3">
              Data from{" "}
              <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="underline">
                CoinGecko API
              </a>{" "}
              · oldest observation {result.source.fetchedAt.replace("T", " ").slice(0, 19)} UTC:{" "}
              <span className="font-mono">{result.source.endpoints.join(" + ")}</span>
            </p>
          </div>
        ) : null}
      </section>

      <RulesPlayground tokens={approvedTokens} />

      <JudgeSandbox tokens={approvedTokens} realTxUrl={latestTransaction?.explorerUrl ?? null} />

      <section className="rounded-2xl border border-line k-surface p-5">
        <h2 className="font-display text-lg font-bold text-ink">4. Verify a previous treasury transfer</h2>
        {latestTransaction ? (
          <div className="mt-3 space-y-2 text-xs">
            <TxReceipt tx={latestTransaction} />
            <div className="flex flex-wrap gap-3">
              {latestTransaction.explorerUrl ? (
                <a
                  href={latestTransaction.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-positive hover:underline"
                >
                  Verify on Solana Explorer <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : null}
              <Link href={`/proposals/${latestTransaction.proposalId}`} className="text-ember-ink hover:underline">
                See the research and votes behind it
              </Link>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-xs text-ink-2">No confirmed transaction on this deployment yet.</p>
        )}
      </section>

      <section className="rounded-2xl border border-line k-surface p-5">
        <h2 className="font-display text-lg font-bold text-ink">5. Review autopilot activity</h2>
        <p className="mt-1 text-xs text-ink-2">
          {mandate.autoExecutionEnabled ? "Autopilot is enabled." : "Autopilot is off."}{" "}
          This history comes from the committee audit log.
        </p>
        {runs.length === 0 ? (
          <p className="mt-2 text-xs text-ink-2">No autopilot runs recorded yet.</p>
        ) : (
          <ul className="mt-3 space-y-2 text-xs">
            {runs.map((r) => (
              <li key={r.startedAt} className="rounded-lg border border-line bg-sunk/50 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">
                    {r.tokenSymbol ? r.tokenSymbol.toUpperCase() : "No pick"}
                    {r.amountUsd !== null ? ` · $${r.amountUsd.toFixed(2)}` : ""}
                  </span>
                  <span className="rounded border border-line px-1.5 py-0.5 text-[10px] uppercase text-ink-2">
                    {r.outcome.replaceAll("_", " ")}
                  </span>
                  <span className="text-ink-3">{r.startedAt.replace("T", " ").slice(0, 16)} UTC</span>
                </div>
                <p className="mt-1 text-ink-2">{r.reason}</p>
                <div className="mt-1 flex gap-3">
                  {r.proposalId ? (
                    <Link href={`/proposals/${r.proposalId}`} className="text-ember-ink hover:underline">
                      Open proposal
                    </Link>
                  ) : null}
                  {r.explorerUrl ? (
                    <a href={r.explorerUrl} target="_blank" rel="noreferrer" className="text-positive hover:underline">
                      Solana Explorer
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-line k-surface p-5 text-xs text-ink-2">
        <h2 className="font-display text-lg font-bold text-ink">Want to run your own committee?</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Install Phantom or Solflare and switch it to Devnet.</li>
          <li>
            Open the <Link href="/committee" className="text-ember-ink hover:underline">Committee Room</Link> to see
            the agents debate, or <Link href="/governance" className="text-ember-ink hover:underline">Governance</Link>{" "}
            to see who can sign.
          </li>
          <li>Ask the Chair to add your wallet as an Observer or Signer; then votes are signed with your wallet.</li>
        </ol>
      </section>
    </div>
  );
}
