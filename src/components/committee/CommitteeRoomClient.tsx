"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { AlertOctagon, ArrowRight, Play, RefreshCw, Scale, ShieldAlert } from "lucide-react";
import { EvidenceTable } from "@/components/committee/EvidenceTable";
import { StatusBadge } from "@/components/committee/StatusBadge";
import { signCommitteeActionHeaders } from "@/lib/auth/client-sign";
import {
  DeliberateProposalBodySchema,
  RunCommitteeWorkflowBodySchema,
} from "@/lib/schemas/request-schemas";
import type {
  AgentReport,
  CommitteeProposalBundle,
  ProposalSummary,
} from "@/types/domain";

interface CommitteeRoomClientProps {
  committeeId?: string;
  initialProposals: ProposalSummary[];
  initialBundle: CommitteeProposalBundle | null;
}

function getLatestReport(reports: AgentReport[], kind: AgentReport["agentType"]): AgentReport | null {
  return [...reports].reverse().find((r) => r.agentType === kind) ?? null;
}

export function CommitteeRoomClient({
  committeeId,
  initialProposals,
  initialBundle,
}: CommitteeRoomClientProps) {
  const { publicKey, signMessage } = useWallet();
  const [proposals, setProposals] = useState<ProposalSummary[]>(initialProposals);
  const [bundle, setBundle] = useState<CommitteeProposalBundle | null>(initialBundle);
  const effectiveCommitteeId =
    committeeId ??
    bundle?.proposal.committeeId ??
    proposals[0]?.committeeId ??
    "11111111-1111-4111-8111-111111111111";
  const [loadingBundle, setLoadingBundle] = useState(false);
  const [runningAction, setRunningAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function selectProposal(proposalId: string) {
    setLoadingBundle(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/proposals/${proposalId}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load proposal bundle");
      const next = (await res.json()) as CommitteeProposalBundle;
      setBundle(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load proposal");
    } finally {
      setLoadingBundle(false);
    }
  }

  async function refreshProposalsList() {
    const res = await fetch("/api/proposals", { cache: "no-store" });
    if (!res.ok) {
      throw new Error("Failed to reload proposals list");
    }
    const json = (await res.json()) as { proposals: ProposalSummary[] };
    setProposals(json.proposals);
  }

  async function handleRunFullWorkflow() {
    setRunningAction(true);
    setErrorMsg(null);
    try {
      const preflight = RunCommitteeWorkflowBodySchema.safeParse({
        maxCandidates: 3,
        proposedAmountUsd: 20,
        forceRefresh: true,
      });
      if (!preflight.success) {
        throw new Error(preflight.error.issues[0]?.message ?? "Invalid workflow payload");
      }
      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId: effectiveCommitteeId,
        action: "RUN_WORKFLOW",
        targetId: effectiveCommitteeId,
        rawBody: bodyStr,
      });
      const res = await fetch("/api/committee/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const json = (await res.json()) as {
        bundle?: CommitteeProposalBundle;
        error?: { message?: string };
      };
      if (!res.ok || !json.bundle) {
        throw new Error(json.error?.message ?? "Committee workflow execution failed");
      }
      setBundle(json.bundle);
      await refreshProposalsList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Committee workflow failed");
    } finally {
      setRunningAction(false);
    }
  }

  async function handleReDeliberate() {
    if (!bundle) return;
    setRunningAction(true);
    setErrorMsg(null);
    try {
      const preflight = DeliberateProposalBodySchema.safeParse({ forceRefresh: true });
      if (!preflight.success) {
        throw new Error(preflight.error.issues[0]?.message ?? "Invalid deliberation parameters");
      }
      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId: bundle.proposal.committeeId,
        action: "DELIBERATE_PROPOSAL",
        targetId: bundle.proposal.id,
        rawBody: bodyStr,
      });
      const res = await fetch(`/api/proposals/${bundle.proposal.id}/deliberate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Deliberation failed");
      }
      await Promise.all([selectProposal(bundle.proposal.id), refreshProposalsList()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Deliberation failed");
    } finally {
      setRunningAction(false);
    }
  }

  const scoutReport = bundle ? getLatestReport(bundle.agentReports, "scout") : null;
  const analystReport = bundle ? getLatestReport(bundle.agentReports, "analyst") : null;
  const riskReport = bundle ? getLatestReport(bundle.agentReports, "risk") : null;
  const riskAssessment = bundle?.riskAssessment ?? null;
  const treasurerProposal = bundle?.treasurerProposal ?? null;

  const analystReasoning = (analystReport?.reasoning ?? {}) as {
    priceAndVolumeAnalysis?: string;
    liquidityAssessment?: string;
    holderConcentrationStatus?: string;
    holderConcentrationNotes?: string;
    securitySignals?: string[];
    unavailableDataFields?: string[];
  };
  const riskReasoning = (riskReport?.reasoning ?? {}) as {
    disagreementWithAnalyst?: string;
    missingOrUnreliableEvidence?: string[];
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">Committee Room</h1>
          <p className="mt-1 text-sm text-slate-400">
            Independent evidence-grounded deliberation: Scout → Analyst vs. Risk Agent → Treasurer Prep.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={runningAction}
            onClick={handleRunFullWorkflow}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{runningAction ? "Running Committee..." : "Run CoinGecko Committee Workflow"}</span>
          </button>

          {bundle ? (
            <button
              type="button"
              disabled={runningAction || loadingBundle}
              onClick={handleReDeliberate}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${runningAction ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Re-Deliberate Selected</span>
            </button>
          ) : null}
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Proposal Selector Strip */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Committee Queue ({proposals.length})
          </h2>
          <Link href="/opportunities" className="text-xs text-sky-400 hover:text-sky-300">
            Discover more in Opportunities →
          </Link>
        </div>

        {proposals.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            No proposals in the committee queue yet. Run the workflow above or promote an asset from{" "}
            <Link href="/opportunities" className="text-sky-400 underline">
              Opportunities
            </Link>
            .
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {proposals.map((p) => {
              const selected = bundle?.proposal.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectProposal(p.id)}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                    selected
                      ? "border-sky-400/60 bg-sky-500/15 text-slate-50"
                      : "border-slate-800 bg-[#0d1322] text-slate-300 hover:border-slate-700 hover:text-white"
                  }`}
                >
                  <span className="font-mono font-bold">{p.tokenSymbol}</span>
                  <span className="font-mono text-slate-400">${p.proposedAmountUsd.toFixed(0)}</span>
                  <StatusBadge value={p.status} />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {loadingBundle ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
          Loading proposal deliberation state and persisted evidence...
        </div>
      ) : !bundle ? null : (
        <div className="space-y-6">
          {/* Active Proposal Summary + Execution Trace */}
          <section className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-bold text-slate-50">
                    {bundle.proposal.tokenName} ({bundle.proposal.tokenSymbol})
                  </h2>
                  <StatusBadge value={bundle.proposal.status} />
                  {bundle.proposal.autonomyTier ? (
                    <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                      {bundle.proposal.autonomyTier}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 break-all font-mono text-xs text-slate-400">
                  Allocation Request: ${bundle.proposal.proposedAmountUsd.toFixed(2)} USD · Mint:{" "}
                  {bundle.proposal.tokenAddress} · Policy v{bundle.policyVersion.version}
                </p>
                {bundle.proposal.blockedReason ? (
                  <p className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    <strong>Blocked Reason:</strong> {bundle.proposal.blockedReason}
                  </p>
                ) : null}
              </div>

              <Link
                href={`/proposals/${bundle.proposal.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-slate-700"
              >
                <span>Open Full Dossier</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {bundle.agentExecutions.length > 0 ? (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3 text-[11px]">
                <span className="font-mono uppercase text-slate-500">Trace:</span>
                {bundle.agentExecutions.map((step) => (
                  <span
                    key={step.id}
                    className="inline-flex items-center gap-1.5 rounded border border-slate-800 bg-[#0d1322] px-2 py-1 font-mono text-slate-300"
                  >
                    <span>
                      {step.stepOrder}. {step.agentType}
                    </span>
                    <StatusBadge value={step.status} />
                  </span>
                ))}
              </div>
            ) : null}
          </section>

          {/* Scout Discovery Context */}
          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">1. Scout Discovery Reasoning</h3>
              <span className="font-mono text-xs text-slate-400">
                Score: {bundle.proposal.discoveryScore.toFixed(1)} / 100
                {scoutReport ? ` · ${scoutReport.modelId}` : ""}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {scoutReport?.summary ?? bundle.proposal.discoveryReason}
            </p>
          </section>

          {/* Side-by-side Analyst vs Risk Agent Disagreement */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Analyst */}
            <section className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-sky-400" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    2. Analyst Independent Research Memo
                  </h3>
                </div>
                {analystReport ? (
                  <StatusBadge value={analystReport.recommendation} />
                ) : (
                  <StatusBadge value="unavailable" label="Not Run" />
                )}
              </div>

              {!analystReport ? (
                <p className="mt-4 text-xs text-slate-400">
                  Analyst has not deliberated on this proposal yet. Click Re-Deliberate Selected.
                </p>
              ) : (
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
                    <span>Model: {analystReport.modelId}</span>
                    <span>Confidence: {(analystReport.confidence * 100).toFixed(0)}%</span>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3 leading-relaxed text-slate-200">
                    {analystReport.summary}
                  </div>

                  {analystReasoning.priceAndVolumeAnalysis ? (
                    <div>
                      <p className="font-semibold text-slate-300">Price &amp; Volume</p>
                      <p className="mt-1 text-slate-400">{analystReasoning.priceAndVolumeAnalysis}</p>
                    </div>
                  ) : null}

                  {analystReasoning.liquidityAssessment ? (
                    <div>
                      <p className="font-semibold text-slate-300">Liquidity Assessment</p>
                      <p className="mt-1 text-slate-400">{analystReasoning.liquidityAssessment}</p>
                    </div>
                  ) : null}

                  {analystReasoning.holderConcentrationNotes ? (
                    <div>
                      <p className="font-semibold text-slate-300">
                        Holder Concentration ({analystReasoning.holderConcentrationStatus ?? "unavailable"})
                      </p>
                      <p className="mt-1 text-slate-400">
                        {analystReasoning.holderConcentrationNotes}
                      </p>
                    </div>
                  ) : null}

                  {analystReasoning.securitySignals &&
                  analystReasoning.securitySignals.length > 0 ? (
                    <div>
                      <p className="font-semibold text-slate-300">Security Signals</p>
                      <ul className="mt-1 list-disc pl-4 text-slate-400">
                        {analystReasoning.securitySignals.map((sig, idx) => (
                          <li key={idx}>{sig}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {analystReasoning.unavailableDataFields &&
                  analystReasoning.unavailableDataFields.length > 0 ? (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                      <p className="font-semibold text-amber-300">Explicitly Marked Unavailable</p>
                      <ul className="mt-1 list-disc pl-4 font-mono text-[11px] text-amber-200/80">
                        {analystReasoning.unavailableDataFields.map((field) => (
                          <li key={field}>{field}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}
            </section>

            {/* Risk Agent */}
            <section className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    3. Risk Agent Adversarial Challenge
                  </h3>
                </div>
                {riskAssessment ? (
                  <div className="flex items-center gap-1.5">
                    <StatusBadge value={riskAssessment.decision} />
                    <StatusBadge value={riskAssessment.classification} />
                  </div>
                ) : (
                  <StatusBadge value="unavailable" label="Not Run" />
                )}
              </div>

              {!riskAssessment ? (
                <p className="mt-4 text-xs text-slate-400">
                  Risk Agent assessment will populate once deliberation runs.
                </p>
              ) : (
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
                    <span>Risk Score: {riskAssessment.riskScore.toFixed(0)} / 100</span>
                    <span>Blocking: {riskAssessment.isBlocking ? "YES" : "NO"}</span>
                  </div>

                  {riskReasoning.disagreementWithAnalyst ? (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                      <p className="font-semibold text-amber-200">Disagreement With Analyst</p>
                      <p className="mt-1 leading-relaxed text-amber-100/90">
                        {riskReasoning.disagreementWithAnalyst}
                      </p>
                    </div>
                  ) : null}

                  {riskAssessment.policyViolations.length > 0 ? (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3">
                      <p className="flex items-center gap-1.5 font-semibold text-rose-200">
                        <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Policy Violations</span>
                      </p>
                      <ul className="mt-1 list-disc pl-4 font-mono text-[11px] text-rose-200">
                        {riskAssessment.policyViolations.map((v) => (
                          <li key={v}>{v}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div>
                    <p className="font-semibold text-slate-300">
                      Objections ({riskAssessment.objections.length})
                    </p>
                    <ul className="mt-2 space-y-2">
                      {riskAssessment.objections.map((obj, idx) => (
                        <li
                          key={`${obj.title}-${idx}`}
                          className="rounded-lg border border-slate-800 bg-[#0d1322] p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-100">{obj.title}</span>
                            <StatusBadge value={obj.severity} />
                          </div>
                          <p className="mt-1 text-slate-400">{obj.rationale}</p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {riskAssessment.reasonsToReject.length > 0 ? (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3">
                      <p className="font-semibold text-rose-200">Reasons To Reject</p>
                      <ul className="mt-1 list-disc pl-4 text-rose-200/90">
                        {riskAssessment.reasonsToReject.map((reason, idx) => (
                          <li key={idx}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {riskAssessment.reconsiderationConditions.length > 0 ? (
                    <div>
                      <p className="font-semibold text-slate-300">Reconsideration Conditions</p>
                      <ul className="mt-1 list-disc pl-4 text-slate-400">
                        {riskAssessment.reconsiderationConditions.map((cond, idx) => (
                          <li key={idx}>{cond}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          </div>

          {/* Treasurer Structured Proposal (M2 Non-Executing) */}
          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                4. Treasurer Allocation &amp; Policy Authorization
              </h3>
              {treasurerProposal ? (
                <StatusBadge value={treasurerProposal.swapQuoteStatus} label={`Quote: ${treasurerProposal.swapQuoteStatus}`} />
              ) : (
                <StatusBadge value="unavailable" label="Skipped / Gated" />
              )}
            </div>

            {!treasurerProposal ? (
              <p className="mt-2 text-xs text-slate-400">
                Treasurer did not prepare an allocation because the proposal is{" "}
                <strong className="text-slate-200">{bundle.proposal.status}</strong>.
              </p>
            ) : (
              <div className="mt-4 space-y-4 text-xs">
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
                    <dt className="text-slate-400">Proposed Allocation</dt>
                    <dd className="mt-1 font-mono text-sm font-bold text-slate-100">
                      ${treasurerProposal.proposedAllocationUsd.toFixed(2)} USD
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
                    <dt className="text-slate-400">Est. Token Quantity</dt>
                    <dd className="mt-1 font-mono text-sm font-bold text-slate-100">
                      {treasurerProposal.estimatedTokenQuantity !== null
                        ? `${treasurerProposal.estimatedTokenQuantity} ${bundle.proposal.tokenSymbol}`
                        : "Unavailable"}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
                    <dt className="text-slate-400">CoinGecko Spot Ref</dt>
                    <dd className="mt-1 font-mono text-sm font-bold text-slate-100">
                      {treasurerProposal.marketPriceUsd !== null
                        ? `$${treasurerProposal.marketPriceUsd.toFixed(6)}`
                        : "Unavailable"}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
                    <dt className="text-slate-400">Route &amp; Execution</dt>
                    <dd className="mt-1 font-mono text-xs text-sky-300">
                      {treasurerProposal.routeId} · Tier {bundle.proposal.autonomyTier ?? "pending"}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d1322] px-3.5 py-2.5">
                  <span className="text-slate-300">
                    Governance Status:{" "}
                    <strong className="font-mono text-slate-100">{bundle.proposal.status}</strong> ·{" "}
                    {bundle.approvalRequest
                      ? `Quorum ${bundle.approvalRequest.collectedSigners}/${bundle.approvalRequest.requiredSigners}`
                      : "Check deterministic policy & execution controls"}
                  </span>
                  <Link
                    href={`/proposals/${bundle.proposal.id}`}
                    className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:text-sky-200"
                  >
                    <span>Vote &amp; Prepare Execution</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <div>
                    <p className="font-semibold text-slate-300">Execution Assumptions</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-400">
                      {treasurerProposal.executionAssumptions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-300">Deterministic Validation Checks</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 font-mono text-[11px] text-slate-300">
                      {treasurerProposal.validationChecks.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Supporting Evidence Snapshots */}
          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">
              Supporting Market &amp; Chain Evidence ({bundle.evidenceSnapshots.length})
            </h3>
            <EvidenceTable snapshots={[...bundle.evidenceSnapshots].reverse()} />
          </section>
        </div>
      )}
    </div>
  );
}
