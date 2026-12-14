"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { AlertOctagon, ArrowRight, Play, RefreshCw } from "lucide-react";
import { AgentAvatar } from "@/components/brand/AgentAvatar";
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
          <h1 className="k-h1 text-ink">Committee Room</h1>
          <p className="mt-1 text-sm text-ink-2">
            Independent evidence-grounded deliberation: Scout → Analyst vs. Risk Agent → Treasurer Prep.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={runningAction}
            onClick={handleRunFullWorkflow}
            className="inline-flex items-center gap-2 rounded-lg border border-positive/40 bg-positive/15 px-3.5 py-2 text-xs font-semibold text-positive hover:bg-positive/25 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{runningAction ? "Running Committee..." : "Run CoinGecko Committee Workflow"}</span>
          </button>

          {bundle ? (
            <button
              type="button"
              disabled={runningAction || loadingBundle}
              onClick={handleReDeliberate}
              className="inline-flex items-center gap-2 rounded-lg border border-line-strong bg-sunk px-3 py-2 text-xs font-semibold text-ink hover:bg-sunk-2 disabled:opacity-50"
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
          className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Proposal Selector Strip */}
      <section className="rounded-2xl border border-line k-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-2">
            Committee Queue ({proposals.length})
          </h2>
          <Link href="/opportunities" className="text-xs text-ember-ink hover:text-ember-ink">
            Discover more in Opportunities →
          </Link>
        </div>

        {proposals.length === 0 ? (
          <p className="mt-3 text-xs text-ink-2">
            No proposals in the committee queue yet. Run the workflow above or promote an asset from{" "}
            <Link href="/opportunities" className="text-ember-ink underline">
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
                      ? "border-ember/60 bg-ember/15 text-ink"
                      : "border-line bg-sunk/60 text-ink-2 hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <span className="font-mono font-bold">{p.tokenSymbol}</span>
                  <span className="font-mono text-ink-2">${p.proposedAmountUsd.toFixed(0)}</span>
                  <StatusBadge value={p.status} />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {loadingBundle ? (
        <div className="rounded-2xl border border-line k-surface p-8 text-center text-xs text-ink-2">
          Loading proposal deliberation state and persisted evidence...
        </div>
      ) : !bundle ? null : (
        <div className="space-y-6">
          {/* Active Proposal Summary + Execution Trace */}
          <section className="min-w-0 rounded-2xl border border-line k-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-bold text-ink">
                    {bundle.proposal.tokenName} ({bundle.proposal.tokenSymbol})
                  </h2>
                  <StatusBadge value={bundle.proposal.status} />
                  {bundle.proposal.autonomyTier ? (
                    <span className="rounded-md border border-line-strong bg-sunk px-2 py-0.5 font-mono text-[11px] text-ink-2">
                      {bundle.proposal.autonomyTier}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 break-all font-mono text-xs text-ink-2">
                  Allocation Request: ${bundle.proposal.proposedAmountUsd.toFixed(2)} USD · Mint:{" "}
                  {bundle.proposal.tokenAddress} · Policy v{bundle.policyVersion.version}
                </p>
                {bundle.proposal.blockedReason ? (
                  <p className="mt-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
                    <strong>Blocked Reason:</strong> {bundle.proposal.blockedReason}
                  </p>
                ) : null}
              </div>

              <Link
                href={`/proposals/${bundle.proposal.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-sunk px-3 py-2 text-xs font-semibold text-ember-ink hover:bg-sunk-2"
              >
                <span>Open Full Dossier</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {bundle.agentExecutions.length > 0 ? (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[11px]">
                <span className="font-mono uppercase text-ink-3">Trace:</span>
                {bundle.agentExecutions.map((step) => (
                  <span
                    key={step.id}
                    className="inline-flex items-center gap-1.5 rounded border border-line bg-sunk/60 px-2 py-1 font-mono text-ink-2"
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
          <section className="rounded-2xl border border-line k-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
                <AgentAvatar kind="scout" className="h-7 w-7" />
                1. Scout Discovery Reasoning
              </h3>
              <span className="font-mono text-xs text-ink-2">
                Score: {bundle.proposal.discoveryScore.toFixed(1)} / 100
                {scoutReport ? ` · ${scoutReport.modelId}` : ""}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-2">
              {scoutReport?.summary ?? bundle.proposal.discoveryReason}
            </p>
          </section>

          {/* Side-by-side Analyst vs Risk Agent Disagreement */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Analyst */}
            <section className="min-w-0 rounded-2xl border border-line k-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AgentAvatar kind="analyst" className="h-7 w-7" />
                  <h3 className="font-display text-lg font-bold text-ink">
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
                <p className="mt-4 text-xs text-ink-2">
                  Analyst has not deliberated on this proposal yet. Click Re-Deliberate Selected.
                </p>
              ) : (
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between font-mono text-[11px] text-ink-2">
                    <span>Model: {analystReport.modelId}</span>
                    <span>Confidence: {(analystReport.confidence * 100).toFixed(0)}%</span>
                  </div>

                  <div className="rounded-lg border border-line bg-sunk/60 p-3 leading-relaxed text-ink">
                    {analystReport.summary}
                  </div>

                  {analystReasoning.priceAndVolumeAnalysis ? (
                    <div>
                      <p className="font-semibold text-ink-2">Price &amp; Volume</p>
                      <p className="mt-1 text-ink-2">{analystReasoning.priceAndVolumeAnalysis}</p>
                    </div>
                  ) : null}

                  {analystReasoning.liquidityAssessment ? (
                    <div>
                      <p className="font-semibold text-ink-2">Liquidity Assessment</p>
                      <p className="mt-1 text-ink-2">{analystReasoning.liquidityAssessment}</p>
                    </div>
                  ) : null}

                  {analystReasoning.holderConcentrationNotes ? (
                    <div>
                      <p className="font-semibold text-ink-2">
                        Holder Concentration ({analystReasoning.holderConcentrationStatus ?? "unavailable"})
                      </p>
                      <p className="mt-1 text-ink-2">
                        {analystReasoning.holderConcentrationNotes}
                      </p>
                    </div>
                  ) : null}

                  {analystReasoning.securitySignals &&
                  analystReasoning.securitySignals.length > 0 ? (
                    <div>
                      <p className="font-semibold text-ink-2">Security Signals</p>
                      <ul className="mt-1 list-disc pl-4 text-ink-2">
                        {analystReasoning.securitySignals.map((sig, idx) => (
                          <li key={idx}>{sig}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {analystReasoning.unavailableDataFields &&
                  analystReasoning.unavailableDataFields.length > 0 ? (
                    <div className="rounded-lg border border-warning/30 bg-warning/5 p-3">
                      <p className="font-semibold text-warning">Explicitly Marked Unavailable</p>
                      <ul className="mt-1 list-disc pl-4 font-mono text-[11px] text-warning">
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
            <section className="min-w-0 rounded-2xl border border-line k-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AgentAvatar kind="risk" className="h-7 w-7" />
                  <h3 className="font-display text-lg font-bold text-ink">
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
                <p className="mt-4 text-xs text-ink-2">
                  Risk Agent assessment will populate once deliberation runs.
                </p>
              ) : (
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between font-mono text-[11px] text-ink-2">
                    <span>Risk Score: {riskAssessment.riskScore.toFixed(0)} / 100</span>
                    <span>Blocking: {riskAssessment.isBlocking ? "YES" : "NO"}</span>
                  </div>

                  {riskReasoning.disagreementWithAnalyst ? (
                    <div className="rounded-lg border border-warning/40 bg-warning/10 p-3">
                      <p className="font-semibold text-warning">Disagreement With Analyst</p>
                      <p className="mt-1 leading-relaxed text-warning">
                        {riskReasoning.disagreementWithAnalyst}
                      </p>
                    </div>
                  ) : null}

                  {riskAssessment.policyViolations.length > 0 ? (
                    <div className="rounded-lg border border-danger/40 bg-danger/10 p-3">
                      <p className="flex items-center gap-1.5 font-semibold text-danger">
                        <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Policy Violations</span>
                      </p>
                      <ul className="mt-1 list-disc pl-4 font-mono text-[11px] text-danger">
                        {riskAssessment.policyViolations.map((v) => (
                          <li key={v}>{v}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div>
                    <p className="font-semibold text-ink-2">
                      Objections ({riskAssessment.objections.length})
                    </p>
                    <ul className="mt-2 space-y-2">
                      {riskAssessment.objections.map((obj, idx) => (
                        <li
                          key={`${obj.title}-${idx}`}
                          className="rounded-lg border border-line bg-sunk/60 p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-ink">{obj.title}</span>
                            <StatusBadge value={obj.severity} />
                          </div>
                          <p className="mt-1 text-ink-2">{obj.rationale}</p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {riskAssessment.reasonsToReject.length > 0 ? (
                    <div className="rounded-lg border border-danger/40 bg-danger/10 p-3">
                      <p className="font-semibold text-danger">Reasons To Reject</p>
                      <ul className="mt-1 list-disc pl-4 text-danger">
                        {riskAssessment.reasonsToReject.map((reason, idx) => (
                          <li key={idx}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {riskAssessment.reconsiderationConditions.length > 0 ? (
                    <div>
                      <p className="font-semibold text-ink-2">Reconsideration Conditions</p>
                      <ul className="mt-1 list-disc pl-4 text-ink-2">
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
          <section className="rounded-2xl border border-line k-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
                <AgentAvatar kind="treasurer" className="h-7 w-7" />
                4. Treasurer Allocation &amp; Policy Authorization
              </h3>
              {treasurerProposal ? (
                <StatusBadge value={treasurerProposal.swapQuoteStatus} label={`Quote: ${treasurerProposal.swapQuoteStatus}`} />
              ) : (
                <StatusBadge value="unavailable" label="Skipped / Gated" />
              )}
            </div>

            {!treasurerProposal ? (
              <p className="mt-2 text-xs text-ink-2">
                Treasurer did not prepare an allocation because the proposal is{" "}
                <strong className="text-ink">{bundle.proposal.status}</strong>.
              </p>
            ) : (
              <div className="mt-4 space-y-4 text-xs">
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-line bg-sunk/60 p-3">
                    <dt className="text-ink-2">Proposed Allocation</dt>
                    <dd className="mt-1 font-mono text-sm font-bold text-ink">
                      ${treasurerProposal.proposedAllocationUsd.toFixed(2)} USD
                    </dd>
                  </div>
                  <div className="rounded-lg border border-line bg-sunk/60 p-3">
                    <dt className="text-ink-2">Est. Token Quantity</dt>
                    <dd className="mt-1 font-mono text-sm font-bold text-ink">
                      {treasurerProposal.estimatedTokenQuantity !== null
                        ? `${treasurerProposal.estimatedTokenQuantity} ${bundle.proposal.tokenSymbol}`
                        : "Unavailable"}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-line bg-sunk/60 p-3">
                    <dt className="text-ink-2">CoinGecko Spot Ref</dt>
                    <dd className="mt-1 font-mono text-sm font-bold text-ink">
                      {treasurerProposal.marketPriceUsd !== null
                        ? `$${treasurerProposal.marketPriceUsd.toFixed(6)}`
                        : "Unavailable"}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-line bg-sunk/60 p-3">
                    <dt className="text-ink-2">Route &amp; Execution</dt>
                    <dd className="mt-1 font-mono text-xs text-ember-ink">
                      {treasurerProposal.routeId} · Tier {bundle.proposal.autonomyTier ?? "pending"}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-sunk/60 px-3.5 py-2.5">
                  <span className="text-ink-2">
                    Governance Status:{" "}
                    <strong className="font-mono text-ink">{bundle.proposal.status}</strong> ·{" "}
                    {bundle.approvalRequest
                      ? `Quorum ${bundle.approvalRequest.collectedSigners}/${bundle.approvalRequest.requiredSigners}`
                      : "Check deterministic policy & execution controls"}
                  </span>
                  <Link
                    href={`/proposals/${bundle.proposal.id}`}
                    className="inline-flex items-center gap-1 font-semibold text-ember-ink hover:text-ember-ink"
                  >
                    <span>Vote &amp; Prepare Execution</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <div>
                    <p className="font-semibold text-ink-2">Execution Assumptions</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-2">
                      {treasurerProposal.executionAssumptions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-ink-2">Deterministic Validation Checks</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 font-mono text-[11px] text-ink-2">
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
          <section className="rounded-2xl border border-line k-surface p-5">
            <h3 className="mb-3 font-display text-lg font-bold text-ink">
              Supporting Market &amp; Chain Evidence ({bundle.evidenceSnapshots.length})
            </h3>
            <EvidenceTable snapshots={[...bundle.evidenceSnapshots].reverse()} />
          </section>
        </div>
      )}
    </div>
  );
}
