"use client";

import { useState } from "react";
import Link from "next/link";
import { RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { WalletStatusCard } from "@/components/wallet/WalletStatusCard";
import type { CommitteeOverview, TreasurySnapshot } from "@/types/domain";

interface DashboardClientProps {
  initialOverview: CommitteeOverview;
  initialSnapshot: TreasurySnapshot;
}

const AGENT_PIPELINE_STATUS = [
  {
    name: "Scout Agent",
    role: "Opportunity discovery (CoinGecko)",
    status: "Active (Milestone 2)",
  },
  {
    name: "Analyst Agent",
    role: "Evidence-backed due diligence",
    status: "Active (Milestone 2)",
  },
  {
    name: "Risk Agent",
    role: "Independent adversarial challenge",
    status: "Active (Milestone 2)",
  },
  {
    name: "Treasurer Agent",
    role: "Allocation prep (no M2 execution)",
    status: "Prep Only (Milestone 2)",
  },
] as const;

function formatUsdOrUnavailable(value: number | null): string {
  if (value === null) return "Unavailable";
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function DashboardClient({ initialOverview, initialSnapshot }: DashboardClientProps) {
  const [overview, setOverview] = useState<CommitteeOverview>(initialOverview);
  const [snapshot, setSnapshot] = useState<TreasurySnapshot>(initialSnapshot);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  async function handleRefresh() {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const [committeeRes, treasuryRes] = await Promise.all([
        fetch("/api/committee", { cache: "no-store" }),
        fetch("/api/treasury", { cache: "no-store" }),
      ]);
      if (!committeeRes.ok || !treasuryRes.ok) {
        throw new Error("Failed to refresh dashboard data from server");
      }
      const nextOverview = (await committeeRes.json()) as CommitteeOverview;
      const nextTreasury = (await treasuryRes.json()) as { snapshot: TreasurySnapshot };
      setOverview(nextOverview);
      setSnapshot(nextTreasury.snapshot);
    } catch (err) {
      setRefreshError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setRefreshing(false);
    }
  }

  const totalKnownUsd =
    snapshot.multisigVault.totalUsd !== null || snapshot.restrictedExecutionAccount.totalUsd !== null
      ? (snapshot.multisigVault.totalUsd ?? 0) + (snapshot.restrictedExecutionAccount.totalUsd ?? 0)
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">
            {overview.committee.name}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Shared Solana Devnet treasury governance · Active Policy v{overview.activePolicy.version}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>{refreshing ? "Refreshing Devnet..." : "Refresh Devnet State"}</span>
        </button>
      </div>

      {refreshError ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {refreshError}
        </div>
      ) : null}

      {overview.dataSource !== "supabase" ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {overview.dataSource === "unseeded_db"
                ? "Supabase Connected, Committee Not Seeded (Bootstrap Preview)"
                : "Supabase Not Configured (Bootstrap Policy Preview)"}
            </p>
            <p className="mt-0.5 text-amber-200/80">
              {overview.dataSource === "unseeded_db" ? (
                <>
                  Run <code className="font-mono">supabase/seed.sql</code> to populate the Devnet Alpha Committee,
                  Human Chair, Second Signer, and Policy v1.
                </>
              ) : (
                <>
                  Set <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
                  <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> in{" "}
                  <code className="font-mono">.env.local</code> and run{" "}
                  <code className="font-mono">supabase/migrations/0001_init.sql</code> +{" "}
                  <code className="font-mono">0002_milestone2_intelligence.sql</code> to persist committee state.
                </>
              )}{" "}
              Solana Devnet RPC inspection remains live when vault addresses are configured.
            </p>
          </div>
        </div>
      ) : null}

      {/* Top KPI Cards */}
      <section aria-label="Treasury Summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs font-medium text-slate-400">Total Treasury Balance (Known USD)</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-50">
            {formatUsdOrUnavailable(totalKnownUsd)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Multisig SOL:{" "}
            {snapshot.multisigVault.solBalance !== null
              ? `${snapshot.multisigVault.solBalance.toFixed(4)} SOL`
              : snapshot.multisigVault.rpcStatus === "unconfigured"
                ? "Vault unconfigured"
                : "RPC unavailable"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs font-medium text-slate-400">Available Stablecoin Balance</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-emerald-300">
            {snapshot.availableStablecoinBalance !== null
              ? `${snapshot.availableStablecoinBalance.toLocaleString("en-US", { maximumFractionDigits: 2 })} tUSDC`
              : "Unavailable"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Min reserve policy: {formatUsdOrUnavailable(overview.activePolicy.minStablecoinReserveUsd)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs font-medium text-slate-400">Active Proposals</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-50">
            {overview.stats.activeProposals}
          </p>
          <p className="mt-1 text-xs text-slate-400">CoinGecko discovery &amp; committee deliberation active</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <p className="text-xs font-medium text-slate-400">Pending Approvals</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-amber-300">
            {overview.stats.pendingApprovals}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Spent today: {formatUsdOrUnavailable(overview.stats.executedTodayUsd)} /{" "}
            {formatUsdOrUnavailable(overview.activePolicy.dailySpendingLimitUsd)}
          </p>
        </div>
      </section>

      <WalletStatusCard members={overview.members} />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Current Treasury Policy */}
        <section className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">Current Treasury Policy</h2>
            <Link href="/treasury" className="text-xs font-medium text-sky-400 hover:text-sky-300">
              View full vault &amp; policy →
            </Link>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
              <dt className="text-slate-400">Max Trade Size</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-100">
                {formatUsdOrUnavailable(overview.activePolicy.maxTradeSizeUsd)}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
              <dt className="text-slate-400">Daily Spending Limit</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-100">
                {formatUsdOrUnavailable(overview.activePolicy.dailySpendingLimitUsd)}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
              <dt className="text-slate-400">Max Token Exposure</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-100">
                {overview.activePolicy.maxTokenExposurePct}%
              </dd>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
              <dt className="text-slate-400">Max Slippage</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-100">
                {(overview.activePolicy.maxSlippageBps / 100).toFixed(2)}% ({overview.activePolicy.maxSlippageBps} bps)
              </dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span>
              Hybrid Autonomy: Small ≤ ${overview.activePolicy.smallAutoLimitUsd} (
              {overview.activePolicy.autoExecutionEnabled ? "Auto enabled" : "Auto paused"}) · Medium ≤ $
              {overview.activePolicy.mediumChairLimitUsd} (Chair) · Large &gt; $
              {overview.activePolicy.mediumChairLimitUsd} (2 Signers)
            </span>
          </div>
        </section>

        {/* Agent Activity */}
        <section className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">Agent Activity</h2>
            <Link href="/committee" className="text-xs font-medium text-sky-400 hover:text-sky-300">
              Open Committee Room →
            </Link>
          </div>
          <ul className="mt-4 space-y-2.5">
            {AGENT_PIPELINE_STATUS.map((agent) => (
              <li
                key={agent.name}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0d1322] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-100">{agent.name}</p>
                  <p className="text-slate-400">{agent.role}</p>
                </div>
                <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 font-medium text-slate-300">
                  {agent.status}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Recent Proposals Table */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-100">Recent Proposals</h2>
          <Link href="/opportunities" className="text-xs font-medium text-sky-400 hover:text-sky-300">
            View opportunities →
          </Link>
        </div>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="recent-proposals-caption"
          className="table-scroll-region mt-3"
        >
          <table className="w-full border-collapse text-left text-xs">
            <caption id="recent-proposals-caption" className="sr-only">
              Recent investment committee proposals
            </caption>
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th scope="col" className="py-2.5 pr-4 font-medium">Token</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Amount (USD)</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Autonomy Tier</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Discovery Score</th>
                <th scope="col" className="py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {overview.recentProposals.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    No proposals created yet. Scan CoinGecko in Opportunities or run the workflow in the Committee Room.
                  </td>
                </tr>
              ) : (
                overview.recentProposals.map((proposal) => (
                  <tr key={proposal.id} className="border-b border-slate-800/60 text-slate-200">
                    <th scope="row" className="py-2.5 pr-4 font-semibold">
                      <Link href={`/proposals/${proposal.id}`} className="text-sky-400 hover:underline">
                        {proposal.tokenSymbol} ({proposal.tokenName})
                      </Link>
                    </th>
                    <td className="py-2.5 pr-4">${proposal.proposedAmountUsd.toFixed(2)}</td>
                    <td className="py-2.5 pr-4">{proposal.autonomyTier ?? "Unclassified"}</td>
                    <td className="py-2.5 pr-4">{proposal.discoveryScore.toFixed(0)} / 100</td>
                    <td className="py-2.5">{proposal.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Transactions Table */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <h2 className="text-base font-semibold text-slate-100">Recent Transactions</h2>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="recent-tx-caption"
          className="table-scroll-region mt-3"
        >
          <table className="w-full border-collapse text-left text-xs">
            <caption id="recent-tx-caption" className="sr-only">
              Recent Devnet treasury transactions
            </caption>
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th scope="col" className="py-2.5 pr-4 font-medium">Proposal</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Mode</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Route</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Amount (USD)</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Status</th>
                <th scope="col" className="py-2.5 font-medium">Devnet Signature</th>
              </tr>
            </thead>
            <tbody>
              {overview.recentTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    No Devnet transactions recorded yet. Transaction preparation &amp; execution begin in Milestone 4.
                  </td>
                </tr>
              ) : (
                overview.recentTransactions.map((tx) => (
                  <tr key={tx.id} className="border-b border-slate-800/60 text-slate-200">
                    <th scope="row" className="py-2.5 pr-4 font-mono font-normal">
                      <Link href={`/proposals/${tx.proposalId}`} className="text-sky-400 hover:underline">
                        {tx.proposalId.slice(0, 8)}
                      </Link>
                    </th>
                    <td className="py-2.5 pr-4">{tx.executionMode}</td>
                    <td className="py-2.5 pr-4">{tx.routeId}</td>
                    <td className="py-2.5 pr-4">${tx.amountUsd.toFixed(2)}</td>
                    <td className="py-2.5 pr-4">{tx.status}</td>
                    <td className="py-2.5 font-mono">
                      {tx.transactionSignature ? (
                        <a
                          href={`https://explorer.solana.com/tx/${tx.transactionSignature}?cluster=devnet`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-400 hover:underline"
                        >
                          {tx.transactionSignature.slice(0, 12)}...
                        </a>
                      ) : (
                        "Pending"
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
