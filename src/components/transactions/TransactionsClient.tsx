"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, RefreshCw, Terminal } from "lucide-react";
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
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">
            Devnet Execution &amp; Transactions
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Prepared payloads, Devnet simulation telemetry, Squads PDA references, and confirmed
            transaction signatures. Mainnet execution is disabled.
          </p>
        </div>

        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#111827] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-sky-500/40 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span>Refresh Log</span>
        </button>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Total Transactions</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-100">{transactions.length}</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Prepared / Pending</p>
          <p className="mt-1 font-mono text-xl font-bold text-amber-300">
            {countByStatus("prepared") + countByStatus("pending_signatures")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Confirmed on Devnet</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-300">
            {countByStatus("confirmed")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Failed</p>
          <p className="mt-1 font-mono text-xl font-bold text-rose-300">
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
                ? "border-sky-500/50 bg-sky-500/15 text-sky-200"
                : "border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200"
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
          No Devnet transactions match filter &ldquo;{statusFilter}&rdquo;. Approve a proposal in
          Governance and prepare/simulate its transaction on the Proposal Detail page.
        </section>
      ) : (
        <section className="space-y-3">
          {filtered.map((tx) => (
            <article
              key={tx.id}
              className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/proposals/${tx.proposalId}`}
                      className="font-mono text-sm font-semibold text-sky-300 hover:underline"
                    >
                      Proposal {tx.proposalId.slice(0, 8)}
                    </Link>
                    <StatusBadge value={tx.status} />
                    <StatusBadge value={tx.executionMode} />
                    {tx.simulationStatus ? (
                      <StatusBadge value={tx.simulationStatus} label={`SIM: ${tx.simulationStatus}`} />
                    ) : null}
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-400">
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono text-[11px] text-emerald-200 hover:bg-emerald-500/20"
                  >
                    <span>Solana Explorer</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
              </div>

              <dl className="mt-3 grid gap-2 rounded-lg border border-slate-800 bg-[#0d1322] p-3 font-mono text-[11px] sm:grid-cols-2 lg:grid-cols-4">
                <div className="min-w-0">
                  <dt className="text-slate-500">Transaction Signature</dt>
                  <dd className="truncate text-slate-200">
                    {tx.transactionSignature ?? "Not submitted yet"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">Squads Proposal PDA</dt>
                  <dd className="truncate text-slate-200">
                    {tx.squadsProposalPda ?? "N/A (restricted_auto)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Quote Price Ref</dt>
                  <dd className="text-slate-200">
                    {tx.quotePriceUsd ? `$${tx.quotePriceUsd}` : "Unavailable"}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Compute Units</dt>
                  <dd className="text-slate-200">
                    {tx.simulationUnitsConsumed !== null && tx.simulationUnitsConsumed !== undefined
                      ? `${tx.simulationUnitsConsumed} CU`
                      : "Not simulated"}
                  </dd>
                </div>
              </dl>

              {tx.simulationLogs && tx.simulationLogs.length > 0 ? (
                <div className="mt-3 rounded-lg border border-slate-800 bg-black/40 p-3 font-mono text-[11px] text-slate-300">
                  <div className="mb-1 flex items-center gap-1.5 text-slate-400">
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Simulation Program Logs</span>
                  </div>
                  <pre className="overflow-x-auto whitespace-pre-wrap break-all">
                    {tx.simulationLogs.join("\n")}
                  </pre>
                </div>
              ) : null}

              {tx.errorMessage || tx.simulationError ? (
                <p className="mt-2 font-mono text-[11px] text-rose-300">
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
