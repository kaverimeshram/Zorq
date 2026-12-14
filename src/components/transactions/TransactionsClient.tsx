"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, RefreshCw, Terminal } from "lucide-react";
import { TxReceipt } from "@/components/transactions/TxReceipt";
import { StatusBadge } from "@/components/committee/StatusBadge";
import type { TransactionSummary } from "@/types/domain";

export function TransactionsClient({
  initialTransactions,
}: {
  initialTransactions: TransactionSummary[];
}) {
  const [transactions, setTransactions] = useState<TransactionSummary[]>(initialTransactions);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function refresh() {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/transactions", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(err.error?.message ?? "Failed to reload Devnet transactions.");
      }
      const json = (await res.json()) as { transactions: TransactionSummary[] };
      setTransactions(json.transactions);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to refresh transaction log");
    } finally {
      setRefreshing(false);
    }
  }

  const filtered =
    statusFilter === "all"
      ? transactions
      : transactions.filter((tx) => tx.status === statusFilter);

  const countByStatus = (st: string) => transactions.filter((t) => t.status === st).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="k-h1 text-ink">
            What the treasury actually did
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            Every money movement, in plain English first. Each one is a real Solana Devnet transaction from
            the Squads vault; open it on Solana Explorer to check. Mainnet is disabled.
          </p>
        </div>

        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-line-strong k-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-ember/40 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span>Refresh Log</span>
        </button>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          {errorMsg}
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-line k-surface p-4 text-xs">
          <p className="text-ink-2">Total Transactions</p>
          <p className="mt-1 font-mono text-xl font-bold text-ink">{transactions.length}</p>
        </div>
        <div className="rounded-2xl border border-line k-surface p-4 text-xs">
          <p className="text-ink-2">Prepared / Pending</p>
          <p className="mt-1 font-mono text-xl font-bold text-warning">
            {countByStatus("prepared") + countByStatus("pending_signatures")}
          </p>
        </div>
        <div className="rounded-2xl border border-line k-surface p-4 text-xs">
          <p className="text-ink-2">Confirmed on Devnet</p>
          <p className="mt-1 font-mono text-xl font-bold text-positive">
            {countByStatus("confirmed")}
          </p>
        </div>
        <div className="rounded-2xl border border-line k-surface p-4 text-xs">
          <p className="text-ink-2">Failed</p>
          <p className="mt-1 font-mono text-xl font-bold text-danger">
            {countByStatus("failed")}
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {["all", "prepared", "pending_signatures", "submitted", "confirmed", "failed"].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] uppercase ${
              statusFilter === st
                ? "border-ember/50 bg-ember/15 text-ember-ink"
                : "border-line k-surface text-ink-2 hover:text-ink"
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <section className="rounded-2xl border border-line k-surface p-8 text-center text-xs text-ink-2">
          No Devnet transactions match filter &ldquo;{statusFilter}&rdquo;. Approve a proposal in
          Governance and prepare/simulate its transaction on the Proposal Detail page.
        </section>
      ) : (
        <section className="space-y-3">
          {filtered.map((tx) => (
            <article
              key={tx.id}
              className="rounded-2xl border border-line k-surface p-5 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/proposals/${tx.proposalId}`}
                      className="font-mono text-sm font-semibold text-ember-ink hover:underline"
                    >
                      Proposal {tx.proposalId.slice(0, 8)}
                    </Link>
                    <StatusBadge value={tx.status} />
                    <StatusBadge value={tx.executionMode} />
                    {tx.simulationStatus ? (
                      <StatusBadge value={tx.simulationStatus} label={`SIM: ${tx.simulationStatus}`} />
                    ) : null}
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-ink-2">
                    Route {tx.routeId} · Amount ${tx.amountUsd.toFixed(2)} USD · Slippage{" "}
                    {tx.expectedSlippageBps ?? "N/A"} bps · Created{" "}
                    {tx.createdAt.replace("T", " ").slice(0, 19)}Z
                  </p>
                </div>

                {tx.explorerUrl ? (
                  <a
                    href={tx.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-positive/40 bg-positive/10 px-3 py-1.5 font-mono text-[11px] text-positive hover:bg-positive/20"
                  >
                    <span>Solana Explorer</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
              </div>

              <div className="mt-3">
                <TxReceipt tx={tx} />
              </div>

              <dl className="mt-3 grid gap-2 rounded-lg border border-line bg-sunk/60 p-3 font-mono text-[11px] sm:grid-cols-2 lg:grid-cols-4">
                <div className="min-w-0">
                  <dt className="text-ink-3">Transaction Signature</dt>
                  <dd className="truncate text-ink">
                    {tx.transactionSignature ?? "Not submitted yet"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-ink-3">Squads Proposal PDA</dt>
                  <dd className="truncate text-ink">
                    {tx.squadsProposalPda ?? "N/A (restricted_auto)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-3">Quote Price Ref</dt>
                  <dd className="text-ink">
                    {tx.quotePriceUsd ? `$${tx.quotePriceUsd}` : "Unavailable"}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-3">Compute Units</dt>
                  <dd className="text-ink">
                    {tx.simulationUnitsConsumed !== null && tx.simulationUnitsConsumed !== undefined
                      ? `${tx.simulationUnitsConsumed} CU`
                      : "Not simulated"}
                  </dd>
                </div>
              </dl>

              {tx.simulationLogs && tx.simulationLogs.length > 0 ? (
                <details className="mt-3 rounded-lg border border-line bg-sunk p-3 font-mono text-[11px] text-ink-2">
                  <summary className="flex cursor-pointer items-center gap-1.5 text-ink-2">
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Technical details: Solana program logs ({tx.simulationLogs.length} lines)</span>
                  </summary>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all">
                    {tx.simulationLogs.join("\n")}
                  </pre>
                </details>
              ) : null}

              {tx.errorMessage || tx.simulationError ? (
                <p className="mt-2 font-mono text-[11px] text-danger">
                  Error: {tx.errorMessage ?? tx.simulationError}
                </p>
              ) : null}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
