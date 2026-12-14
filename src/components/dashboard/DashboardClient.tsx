"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Compass,
  Landmark,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { StatusBadge } from "@/components/committee/StatusBadge";
import { WalletStatusCard } from "@/components/wallet/WalletStatusCard";
import type {
  AgentExecutionRecord,
  ApprovalRequestRecord,
  CommitteeOverview,
  Opportunity,
  SquadsMultisigStatus,
  TreasurySnapshot,
} from "@/types/domain";

interface DashboardClientProps {
  initialOverview: CommitteeOverview;
  initialSnapshot: TreasurySnapshot;
  initialOpportunities?: Opportunity[];
  initialPendingApprovals?: ApprovalRequestRecord[];
  initialExecutions?: AgentExecutionRecord[];
  initialDailySpentUsd?: number;
  initialSquads?: SquadsMultisigStatus;
}

function fmtUsd(value: number | null): string {
  if (value === null) return "Unavailable";
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function DashboardClient({
  initialOverview,
  initialSnapshot,
  initialOpportunities = [],
  initialPendingApprovals = [],
  initialExecutions = [],
  initialDailySpentUsd = 0,
  initialSquads,
}: DashboardClientProps) {
  const [overview, setOverview] = useState<CommitteeOverview>(initialOverview);
  const [snapshot, setSnapshot] = useState<TreasurySnapshot>(initialSnapshot);
  const [dailySpentUsd, setDailySpentUsd] = useState<number>(initialDailySpentUsd);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleRefresh() {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      const [ovRes, trRes] = await Promise.all([
        fetch("/api/committee", { cache: "no-store" }),
        fetch("/api/treasury", { cache: "no-store" }),
      ]);
      if (!ovRes.ok) {
        const err = (await ovRes.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(err.error?.message ?? "Failed to reload committee overview.");
      }
      if (!trRes.ok) {
        const err = (await trRes.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(err.error?.message ?? "Failed to reload Devnet treasury snapshot.");
      }
      setOverview((await ovRes.json()) as CommitteeOverview);
      const json = (await trRes.json()) as {
        snapshot: TreasurySnapshot;
        dailySpentUsd?: number;
      };
      setSnapshot(json.snapshot);
      if (typeof json.dailySpentUsd === "number") {
        setDailySpentUsd(json.dailySpentUsd);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to sync dashboard state.");
    } finally {
      setRefreshing(false);
    }
  }

  const totalKnownUsd =
    snapshot.multisigVault.totalUsd !== null ||
    snapshot.restrictedExecutionAccount.totalUsd !== null
      ? (snapshot.multisigVault.totalUsd ?? 0) +
        (snapshot.restrictedExecutionAccount.totalUsd ?? 0)
      : null;

  const blockedOrFailedProposals = overview.recentProposals.filter((p) =>
    ["blocked_by_risk", "failed", "needs_more_data"].includes(p.status)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">
            {overview.committee.name}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Institutional Multi-Agent Treasury Dashboard · Policy v
            {overview.activePolicy.version} · Mode:{" "}
            <span className="font-mono text-slate-200">{overview.dataSource}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/committee"
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
          >
            <span>Open Committee Room</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111827] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-sky-500/40 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Sync State</span>
          </button>
        </div>
      </div>

      {/* Top KPI Grid */}
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>Total Treasury Value</span>
            <Landmark className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50">
            {fmtUsd(totalKnownUsd)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            Available tUSDC: {fmtUsd(snapshot.availableStablecoinBalance)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>Pending Approvals</span>
            <ShieldCheck className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50">
            {overview.stats.pendingApprovals || initialPendingApprovals.length}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            Squads:{" "}
            {initialSquads?.threshold !== null && initialSquads?.threshold !== undefined
              ? `${initialSquads.threshold}/${initialSquads.membersCount ?? "?"} Devnet`
              : "Unconfigured PDA"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>Active Proposals</span>
            <Activity className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50">
            {overview.stats.activeProposals}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            Daily Spend: ${dailySpentUsd.toFixed(2)} / ${overview.activePolicy.dailySpendingLimitUsd}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>Risk Alerts &amp; Opportunities</span>
            <Compass className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50">
            {blockedOrFailedProposals.length} alerts / {initialOpportunities.length} opps
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            Reserve min ${overview.activePolicy.minStablecoinReserveUsd}
          </p>
        </div>
      </section>

      <WalletStatusCard members={overview.members} />

      {/* Main Content Grid: Proposals + Governance Alerts + Market Opportunities + Execution */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Recent Investment Proposals</h2>
            <Link href="/committee" className="text-sky-400 hover:underline">
              Committee Room →
            </Link>
          </div>
          {overview.recentProposals.length === 0 ? (
            <p className="mt-3 text-slate-400">
              No proposals yet. Scan CoinGecko in Opportunities or start a Committee Workflow.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {overview.recentProposals.slice(0, 6).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/proposals/${p.id}`}
                      className="font-semibold text-slate-100 hover:text-sky-300"
                    >
                      {p.tokenSymbol} · ${p.proposedAmountUsd.toFixed(2)}
                    </Link>
                    <p className="truncate text-[11px] text-slate-400">{p.discoveryReason}</p>
                  </div>
                  <StatusBadge value={p.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              CoinGecko Market Opportunities
            </h2>
            <Link href="/opportunities" className="text-sky-400 hover:underline">
              Explore All →
            </Link>
          </div>
          {initialOpportunities.length === 0 ? (
            <p className="mt-3 text-slate-400">
              No persisted CoinGecko market scans yet. Open Opportunities to fetch live listings.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {initialOpportunities.slice(0, 5).map((opp) => (
                <li
                  key={opp.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2 font-mono text-[11px]"
                >
                  <div>
                    <span className="font-semibold text-slate-100">{opp.tokenSymbol}</span>{" "}
                    <span className="text-slate-400">({opp.signalType})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sky-300">Score {opp.discoveryScore.toFixed(0)}</span>
                    <StatusBadge value={opp.dataStatus} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Recent Devnet Transactions</h2>
            <Link href="/transactions" className="text-sky-400 hover:underline">
              Transactions →
            </Link>
          </div>
          {overview.recentTransactions.length === 0 ? (
            <p className="mt-3 text-slate-400">No Devnet transactions executed yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {overview.recentTransactions.slice(0, 5).map((tx) => (
                <li
                  key={tx.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2 font-mono text-[11px]"
                >
                  <div>
                    <Link href={`/proposals/${tx.proposalId}`} className="text-sky-300 hover:underline">
                      ${tx.amountUsd.toFixed(2)} via {tx.routeId}
                    </Link>
                  </div>
                  <StatusBadge value={tx.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Agent Activity &amp; Risk Alerts</span>
            </h2>
            <Link href="/audit" className="text-sky-400 hover:underline">
              Audit Log →
            </Link>
          </div>
          {initialExecutions.length === 0 ? (
            <p className="mt-3 text-slate-400">No agent execution runs logged yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {initialExecutions.slice(0, 5).map((ex) => (
                <li
                  key={ex.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2 font-mono text-[11px]"
                >
                  <span className="text-slate-200">
                    #{ex.stepOrder} {ex.agentType} · {ex.modelId}
                  </span>
                  <StatusBadge value={ex.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
