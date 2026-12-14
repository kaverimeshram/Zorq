"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { EvidenceTable } from "@/components/committee/EvidenceTable";
import { StatusBadge } from "@/components/committee/StatusBadge";
import type { CommitteeProposalBundle } from "@/types/domain";

export function ProposalDetailClient({
  initialBundle,
}: {
  initialBundle: CommitteeProposalBundle;
}) {
  const [bundle, setBundle] = useState<CommitteeProposalBundle>(initialBundle);
  const [amountInput, setAmountInput] = useState(
    String(initialBundle.proposal.proposedAmountUsd)
  );
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleReDeliberate(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    setErrorMsg(null);
    try {
      const nextAmount = Number(amountInput);
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
        throw new Error("Proposed USD amount must be positive.");
      }

      const res = await fetch(`/api/proposals/${bundle.proposal.id}/deliberate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposedAmountUsd: nextAmount, forceRefresh: true }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Re-deliberation failed");
      }

      const detailRes = await fetch(`/api/proposals/${bundle.proposal.id}`, {
        cache: "no-store",
      });
      if (!detailRes.ok) throw new Error("Failed to reload updated proposal details");
      setBundle((await detailRes.json()) as CommitteeProposalBundle);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to re-deliberate");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <Link
            href="/committee"
            className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:text-sky-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Committee Room</span>
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-50">
              {bundle.proposal.tokenName} ({bundle.proposal.tokenSymbol})
            </h1>
            <StatusBadge value={bundle.proposal.status} />
          </div>
          <p className="mt-1 break-all font-mono text-xs text-slate-400">
            Proposal {bundle.proposal.id} · Thread {bundle.proposal.threadId}
          </p>
        </div>

        <form onSubmit={handleReDeliberate} className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-1.5 text-xs">
            <span className="text-slate-400">USD</span>
            <input
              type="number"
              min="1"
              step="0.01"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-20 bg-transparent font-mono text-slate-100 focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{running ? "Running Workflow..." : "Re-Run Deliberation"}</span>
          </button>
        </form>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Metadata Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Proposed Amount</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-100">
            ${bundle.proposal.proposedAmountUsd.toFixed(2)} USD
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            Tier: {bundle.proposal.autonomyTier ?? "Unclassified"}
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Risk Decision</p>
          <div className="mt-1.5 flex items-center gap-2">
            {bundle.riskAssessment ? (
              <>
                <StatusBadge value={bundle.riskAssessment.decision} />
                <span className="font-mono text-slate-300">
                  {bundle.riskAssessment.riskScore}/100
                </span>
              </>
            ) : (
              <span className="text-slate-400">Not evaluated</span>
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400">
            Policy v{bundle.policyVersion.version} (max ${bundle.policyVersion.maxTradeSizeUsd})
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Treasurer Prep</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-100">
            {bundle.treasurerProposal
              ? `$${bundle.treasurerProposal.proposedAllocationUsd.toFixed(2)}`
              : "Not Prepared"}
          </p>
          <p className="mt-1 font-mono text-[11px] text-amber-300">
            Milestone 2: Execution Disabled
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Evidence &amp; Reports</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-100">
            {bundle.evidenceSnapshots.length} / {bundle.agentReports.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Snapshots / Validated Agent Reports
          </p>
        </div>
      </section>

      {/* All Agent Reports */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <h2 className="text-sm font-semibold text-slate-100">
          Agent Reports ({bundle.agentReports.length})
        </h2>
        <div className="mt-4 space-y-4">
          {bundle.agentReports.length === 0 ? (
            <p className="text-xs text-slate-400">No agent reports persisted yet.</p>
          ) : (
            bundle.agentReports.map((rep) => (
              <article
                key={rep.id}
                className="rounded-lg border border-slate-800 bg-[#0d1322] p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold uppercase text-sky-300">
                      {rep.agentType}
                    </span>
                    <StatusBadge value={rep.recommendation} />
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {rep.modelId} · conf {(rep.confidence * 100).toFixed(0)}% · citations{" "}
                    {rep.evidenceIds.length}
                  </span>
                </div>
                <p className="mt-2 leading-relaxed text-slate-200">{rep.summary}</p>
              </article>
            ))
          )}
        </div>
      </section>

      {/* Persisted Evidence */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-100">
          Market &amp; Chain Evidence Snapshots
        </h2>
        <EvidenceTable snapshots={bundle.evidenceSnapshots} />
      </section>

      {/* Execution & Status Transition Logs */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-5">
          <h2 className="text-sm font-semibold text-slate-100">Agent Execution Trace</h2>
          {bundle.agentExecutions.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">No agent execution records yet.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-xs">
              {bundle.agentExecutions.map((ex) => (
                <li
                  key={ex.id}
                  className="rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-slate-200">
                      #{ex.stepOrder} {ex.agentType} (attempt {ex.attempt} · {ex.modelId})
                    </span>
                    <div className="flex items-center gap-2">
                      <StatusBadge value={ex.status} />
                      <span className="font-mono text-[10px] text-slate-500">
                        {ex.completedAt ? ex.completedAt.slice(11, 19) + "Z" : "running"}
                      </span>
                    </div>
                  </div>
                  {ex.errorMessage ? (
                    <p className="mt-1 break-all font-mono text-[11px] text-rose-300">
                      Error: {ex.errorMessage}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-5">
          <h2 className="text-sm font-semibold text-slate-100">Proposal Status History</h2>
          {bundle.statusChanges.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">No status transitions logged yet.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-xs">
              {bundle.statusChanges.map((sc) => (
                <li
                  key={sc.id}
                  className="rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-slate-200">
                      {sc.fromStatus ?? "INIT"} → {sc.toStatus}
                    </span>
                    <span className="text-slate-500">{sc.changedBy}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">{sc.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
