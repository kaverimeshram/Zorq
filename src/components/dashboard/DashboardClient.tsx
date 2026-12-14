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
import { AgentAvatar } from "@/components/brand/AgentAvatar";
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
          <h1 className="k-h1 text-ink">
            {overview.committee.name}
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            Institutional Multi-Agent Treasury Dashboard · Policy v
            {overview.activePolicy.version} · Mode:{" "}
            <span className="font-mono text-ink">{overview.dataSource}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/committee"
            className="inline-flex items-center gap-1.5 rounded-lg border border-ember/40 bg-ember/15 px-3.5 py-2 text-xs font-semibold text-ember-ink hover:bg-ember/25"
          >
            <span>Open Committee Room</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong k-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-ember/40 disabled:opacity-50"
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
          className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          {errorMsg}
        </div>
      ) : null}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line k-surface p-4 text-xs">
          <div className="flex items-center justify-between text-ink-2">
            <span>Total Treasury Value</span>
            <Landmark className="h-3.5 w-3.5 text-ember-ink" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-ink">
            {fmtUsd(totalKnownUsd)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-ink-2">
            Available tUSDC: {fmtUsd(snapshot.availableStablecoinBalance)}
          </p>
        </div>

        <div className="rounded-2xl border border-line k-surface p-4 text-xs">
          <div className="flex items-center justify-between text-ink-2">
            <span>Pending Approvals</span>
            <ShieldCheck className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-ink">
            {overview.stats.pendingApprovals || initialPendingApprovals.length}
          </p>
          <p className="mt-1 font-mono text-[11px] text-ink-2">
            Squads:{" "}
            {initialSquads?.threshold !== null && initialSquads?.threshold !== undefined
              ? `${initialSquads.threshold}/${initialSquads.membersCount ?? "?"} Devnet`
              : "Unconfigured PDA"}
          </p>
        </div>

        <div className="rounded-2xl border border-line k-surface p-4 text-xs">
          <div className="flex items-center justify-between text-ink-2">
            <span>Active Proposals</span>
            <Activity className="h-3.5 w-3.5 text-positive" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-ink">
            {overview.stats.activeProposals}
          </p>
          <p className="mt-1 font-mono text-[11px] text-ink-2">
            Daily Spend: ${dailySpentUsd.toFixed(2)} / ${overview.activePolicy.dailySpendingLimitUsd}
          </p>
        </div>

        <div className="rounded-2xl border border-line k-surface p-4 text-xs">
          <div className="flex items-center justify-between text-ink-2">
            <span>Risk Alerts &amp; Opportunities</span>
            <Compass className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-ink">
            {blockedOrFailedProposals.length} alerts / {initialOpportunities.length} opps
          </p>
          <p className="mt-1 font-mono text-[11px] text-ink-2">
            Reserve min ${overview.activePolicy.minStablecoinReserveUsd}
          </p>
        </div>
      </section>

      <WalletStatusCard members={overview.members} />

      {/* Main Content Grid: Proposals + Governance Alerts + Market Opportunities + Execution */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-line k-surface p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-ink">Recent Investment Proposals</h2>
            <Link href="/committee" className="text-ember-ink hover:underline">
              Committee Room →
            </Link>
          </div>
          {overview.recentProposals.length === 0 ? (
            <p className="mt-3 text-ink-2">
              No proposals yet. Scan CoinGecko in Opportunities or start a Committee Workflow.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {overview.recentProposals.slice(0, 6).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line bg-sunk/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/proposals/${p.id}`}
                      className="font-semibold text-ink hover:text-ember-ink"
                    >
                      {p.tokenSymbol} · ${p.proposedAmountUsd.toFixed(2)}
                    </Link>
                    <p className="truncate text-[11px] text-ink-2">{p.discoveryReason}</p>
                  </div>
                  <StatusBadge value={p.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-line k-surface p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-ink">
              CoinGecko Market Opportunities
            </h2>
            <Link href="/opportunities" className="text-ember-ink hover:underline">
              Explore All →
            </Link>
          </div>
          {initialOpportunities.length === 0 ? (
            <p className="mt-3 text-ink-2">
              No persisted CoinGecko market scans yet. Open Opportunities to fetch live listings.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {initialOpportunities.slice(0, 5).map((opp) => (
                <li
                  key={opp.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line bg-sunk/60 px-3 py-2 font-mono text-[11px]"
                >
                  <div>
                    <span className="font-semibold text-ink">{opp.tokenSymbol}</span>{" "}
                    <span className="text-ink-2">({opp.signalType})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-ember-ink">Score {opp.discoveryScore.toFixed(0)}</span>
                    <StatusBadge value={opp.dataStatus} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-line k-surface p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-ink">Recent Devnet Transactions</h2>
            <Link href="/transactions" className="text-ember-ink hover:underline">
              Transactions →
            </Link>
          </div>
          {overview.recentTransactions.length === 0 ? (
            <p className="mt-3 text-ink-2">No Devnet transactions executed yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {overview.recentTransactions.slice(0, 5).map((tx) => (
                <li
                  key={tx.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line bg-sunk/60 px-3 py-2 font-mono text-[11px]"
                >
                  <div>
                    <Link href={`/proposals/${tx.proposalId}`} className="text-ember-ink hover:underline">
                      ${tx.amountUsd.toFixed(2)} via {tx.routeId}
                    </Link>
                  </div>
                  <StatusBadge value={tx.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-line k-surface p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 font-display text-lg font-bold text-ink">
              <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
              <span>Agent Activity &amp; Risk Alerts</span>
            </h2>
            <Link href="/audit" className="text-ember-ink hover:underline">
              Audit Log →
            </Link>
          </div>
          {initialExecutions.length === 0 ? (
            <p className="mt-3 text-ink-2">No agent execution runs logged yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {initialExecutions.slice(0, 5).map((ex) => (
                <li
                  key={ex.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line bg-sunk/60 px-3 py-2 font-mono text-[11px]"
                >
                  <span className="flex items-center gap-2 text-ink">
                    {ex.agentType !== "policy_gate" ? (
                      <AgentAvatar kind={ex.agentType} className="h-5 w-5 shrink-0" />
                    ) : null}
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
