"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { Transaction } from "@solana/web3.js";
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { EvidenceTable } from "@/components/committee/EvidenceTable";
import { StatusBadge } from "@/components/committee/StatusBadge";
import {
  base64ToUint8,
  signCommitteeActionHeaders,
  uint8ToBase64,
} from "@/lib/auth/client-sign";
import {
  DeliberateProposalBodySchema,
  PrepareTransactionBodySchema,
  ProposalRejectBodySchema,
  ProposalVoteBodySchema,
} from "@/lib/schemas/request-schemas";
import type {
  CommitteeProposalBundle,
  PolicyEvaluationResult,
} from "@/types/domain";

export function ProposalDetailClient({
  initialBundle,
}: {
  initialBundle: CommitteeProposalBundle;
}) {
  const { publicKey, signMessage, signTransaction } = useWallet();
  const [bundle, setBundle] = useState<CommitteeProposalBundle>(initialBundle);
  const [amountInput, setAmountInput] = useState(
    String(initialBundle.proposal.proposedAmountUsd)
  );
  const [routeId, setRouteId] = useState(
    initialBundle.treasurerProposal?.routeId ?? "devnet-test-escrow"
  );
  const [voteComment, setVoteComment] = useState(
    "Verified CoinGecko evidence, risk objections, and deterministic policy rules."
  );
  const [preparedPayloadB64, setPreparedPayloadB64] = useState<string | null>(
    initialBundle.transactions[0]?.preparedTxBase64 ?? null
  );
  const [policyEvaluation, setPolicyEvaluation] = useState<PolicyEvaluationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const committeeId = bundle.proposal.committeeId;
  const latestTx = bundle.transactions[0] ?? null;
  const effectivePreparedB64 = latestTx?.preparedTxBase64 ?? preparedPayloadB64 ?? null;

  async function reloadBundle() {
    const detailRes = await fetch(`/api/proposals/${bundle.proposal.id}`, {
      cache: "no-store",
    });
    if (!detailRes.ok) throw new Error("Failed to reload updated proposal details");
    setBundle((await detailRes.json()) as CommitteeProposalBundle);
  }

  async function handleReDeliberate(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const nextAmount = Number(amountInput);
      const preflight = DeliberateProposalBodySchema.safeParse({
        proposedAmountUsd: nextAmount,
        forceRefresh: true,
      });
      if (!preflight.success) {
        throw new Error(preflight.error.issues[0]?.message ?? "Invalid USD amount.");
      }

      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId,
        action: "DELIBERATE_PROPOSAL",
        targetId: bundle.proposal.id,
        rawBody: bodyStr,
      });

      const res = await fetch(`/api/proposals/${bundle.proposal.id}/deliberate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const json = (await res.json()) as {
        policyEvaluation?: PolicyEvaluationResult | null;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Re-deliberation failed");
      }
      if (json.policyEvaluation) setPolicyEvaluation(json.policyEvaluation);
      await reloadBundle();
      setActionMsg("Multi-agent workflow completed and updated deterministic policy state.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to re-deliberate");
    } finally {
      setRunning(false);
    }
  }

  async function handleEvaluatePolicy() {
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/policy/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: bundle.proposal.id,
          routeId,
          network: "devnet",
        }),
      });
      const json = (await res.json()) as {
        evaluation?: PolicyEvaluationResult;
        error?: { message?: string };
      };
      if (!res.ok || !json.evaluation) {
        throw new Error(json.error?.message ?? "Policy evaluation failed");
      }
      setPolicyEvaluation(json.evaluation);
      setActionMsg(`Deterministic Policy Engine returned ${json.evaluation.decision}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Policy evaluation error");
    } finally {
      setRunning(false);
    }
  }

  async function handleVote(decision: "approve" | "reject" | "request_research") {
    setRunning(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const preflight = ProposalVoteBodySchema.safeParse({
        decision,
        comment: voteComment.trim() || `Governance action (${decision}) from Proposal Detail UI`,
      });
      if (!preflight.success) {
        throw new Error(preflight.error.issues[0]?.message ?? "Invalid vote parameters.");
      }
      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId,
        action: "VOTE_PROPOSAL",
        targetId: bundle.proposal.id,
        rawBody: bodyStr,
      });

      const res = await fetch(`/api/proposals/${bundle.proposal.id}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const json = (await res.json()) as {
        proposalStatus?: string;
        collectedApprovals?: number;
        requiredSigners?: number;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? "Vote rejected");
      await reloadBundle();
      setActionMsg(
        `Signed vote "${decision}" persisted (${json.collectedApprovals ?? 0}/${json.requiredSigners ?? 1}). Status: ${json.proposalStatus}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to cast signed vote");
    } finally {
      setRunning(false);
    }
  }

  async function handleRejectDirect() {
    setRunning(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const preflight = ProposalRejectBodySchema.safeParse({
        reason: voteComment.trim() || "Rejected prior to Devnet execution.",
      });
      if (!preflight.success) {
        throw new Error(preflight.error.issues[0]?.message ?? "Invalid rejection reason.");
      }
      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId,
        action: "REJECT_PROPOSAL",
        targetId: bundle.proposal.id,
        rawBody: bodyStr,
      });

      const res = await fetch(`/api/proposals/${bundle.proposal.id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? "Rejection failed");
      await reloadBundle();
      setActionMsg("Proposal rejected with signed wallet authorization.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to reject proposal");
    } finally {
      setRunning(false);
    }
  }

  async function handlePrepareTx() {
    setRunning(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const preflight = PrepareTransactionBodySchema.safeParse({
        routeId,
        network: "devnet",
        ...(publicKey ? { feePayer: publicKey.toBase58() } : {}),
      });
      if (!preflight.success) {
        throw new Error(preflight.error.issues[0]?.message ?? "Invalid transaction parameters.");
      }
      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId,
        action: "PREPARE_TX",
        targetId: bundle.proposal.id,
        rawBody: bodyStr,
      });

      const res = await fetch(`/api/proposals/${bundle.proposal.id}/prepare-tx`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const json = (await res.json()) as {
        transaction?: { id: string; executionMode: string };
        serializedTxBase64?: string;
        policyEvaluation?: PolicyEvaluationResult;
        error?: { message?: string };
      };
      if (!res.ok || !json.transaction) {
        throw new Error(json.error?.message ?? "Transaction preparation blocked");
      }
      if (json.serializedTxBase64) setPreparedPayloadB64(json.serializedTxBase64);
      if (json.policyEvaluation) setPolicyEvaluation(json.policyEvaluation);
      await reloadBundle();
      setActionMsg(
        `Prepared ${json.transaction.executionMode} Devnet payload (${json.transaction.id.slice(0, 8)}). Run Simulation next.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to prepare transaction");
    } finally {
      setRunning(false);
    }
  }

  async function handleSimulateTx() {
    if (!latestTx) return;
    setRunning(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const bodyStr = JSON.stringify({
        transactionId: latestTx.id,
        ...(effectivePreparedB64 ? { serializedTxBase64: effectivePreparedB64 } : {}),
      });
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId,
        action: "SIMULATE_TX",
        targetId: latestTx.id,
        rawBody: bodyStr,
      });

      const res = await fetch(`/api/proposals/${bundle.proposal.id}/simulate-tx`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const json = (await res.json()) as {
        simulation?: { passed: boolean; unitsConsumed: number | null };
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? "Solana simulation failed");
      await reloadBundle();
      setActionMsg(
        `Devnet simulation PASSED (${json.simulation?.unitsConsumed ?? 0} compute units). Ready to execute.`
      );
    } catch (err) {
      await reloadBundle().catch(() => undefined);
      setErrorMsg(err instanceof Error ? err.message : "Simulation failed");
    } finally {
      setRunning(false);
    }
  }

  async function handleExecuteTx() {
    if (!latestTx) return;
    setRunning(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      let signedTxBase64: string | undefined;
      if (latestTx.executionMode === "squads_multisig") {
        if (!effectivePreparedB64) {
          throw new Error("Prepared multisig payload missing; click Prepare Devnet Tx first.");
        }
        if (!signTransaction) {
          throw new Error("Connect a wallet capable of signing Devnet transactions.");
        }
        const tx = Transaction.from(base64ToUint8(effectivePreparedB64));
        const signedTx = await signTransaction(tx);
        signedTxBase64 = uint8ToBase64(signedTx.serialize());
      }

      const bodyStr = JSON.stringify({
        transactionId: latestTx.id,
        network: "devnet",
        ...(signedTxBase64 ? { signedTxBase64 } : {}),
      });
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId,
        action: "EXECUTE_TX",
        targetId: latestTx.id,
        rawBody: bodyStr,
      });

      const res = await fetch(`/api/proposals/${bundle.proposal.id}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const json = (await res.json()) as {
        signature?: string;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? "Devnet execution failed");
      await reloadBundle();
      setActionMsg(`Confirmed on Solana Devnet: ${json.signature}`);
    } catch (err) {
      await reloadBundle().catch(() => undefined);
      setErrorMsg(err instanceof Error ? err.message : "Execution failed");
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
            <span>{running ? "Working..." : "Re-Run Deliberation"}</span>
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

      {actionMsg ? (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {actionMsg}
        </div>
      ) : null}

      {/* Summary Metadata Cards */}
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
          <p className="text-slate-400">Treasurer Prep &amp; Execution</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-100">
            {bundle.treasurerProposal
              ? `$${bundle.treasurerProposal.proposedAllocationUsd.toFixed(2)}`
              : "Not Prepared"}
          </p>
          <p className="mt-1 font-mono text-[11px] text-sky-300">
            {latestTx
              ? `Tx ${latestTx.status} · Sim ${latestTx.simulationStatus ?? "none"}`
              : "Ready for Policy & Governance Gate"}
          </p>
        </div>

        <div className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs">
          <p className="text-slate-400">Governance Quorum</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-100">
            {bundle.approvalRequest
              ? `${bundle.approvalRequest.collectedSigners} / ${bundle.approvalRequest.requiredSigners}`
              : "No Request"}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            {bundle.approvalRequest?.policyDecision ?? "Evaluate deterministic policy"}
          </p>
        </div>
      </section>

      {/* Deterministic Policy Engine & Governance/Execution Controls */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-100">
              Governance Authorization &amp; Solana Devnet Execution
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={routeId}
              onChange={(e) => setRouteId(e.target.value)}
              aria-label="Execution route"
              className="rounded-lg border border-slate-700 bg-[#0d1322] px-2.5 py-1.5 font-mono text-[11px] text-slate-200"
            >
              {bundle.policyVersion.approvedRoutes.map((r) => (
                <option key={r} value={r}>
                  route: {r}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={running}
              onClick={handleEvaluatePolicy}
              className="rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-1.5 font-medium text-slate-200 hover:border-sky-500/40"
            >
              Check Deterministic Policy
            </button>
          </div>
        </div>

        {/* Action Buttons Row */}
        <div className="mt-4 space-y-3 border-t border-slate-800 pt-4">
          <input
            type="text"
            value={voteComment}
            onChange={(e) => setVoteComment(e.target.value)}
            aria-label="Governance comment or rejection rationale"
            placeholder="Governance rationale recorded with your Ed25519 signature..."
            className="w-full rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-1.5 text-slate-100 placeholder-slate-500"
          />
          <div className="flex flex-wrap items-center gap-2.5">
            {bundle.proposal.status === "awaiting_approval" ? (
              <>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => handleVote("approve")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign &amp; Approve Vote</span>
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => handleVote("request_research")}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                >
                  Request More Research
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => handleVote("reject")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reject</span>
                </button>
              </>
            ) : null}

            {["approved", "approved_auto"].includes(bundle.proposal.status) ? (
              <>
                {!latestTx || latestTx.status === "failed" ? (
                  <button
                    type="button"
                    disabled={running}
                    onClick={handlePrepareTx}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-1.5 font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{latestTx?.status === "failed" ? "Re-Prepare Devnet Tx" : "Prepare Devnet Tx"}</span>
                  </button>
                ) : null}

                {latestTx &&
                latestTx.status !== "failed" &&
                latestTx.simulationStatus !== "passed" &&
                latestTx.status !== "confirmed" ? (
                  <button
                    type="button"
                    disabled={running}
                    onClick={handleSimulateTx}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    Run Devnet Simulation
                  </button>
                ) : null}

                {latestTx &&
                latestTx.status !== "failed" &&
                latestTx.simulationStatus === "passed" &&
                latestTx.status !== "confirmed" ? (
                  <button
                    type="button"
                    disabled={running}
                    onClick={handleExecuteTx}
                    className="rounded-lg border border-emerald-500/50 bg-emerald-500/20 px-4 py-1.5 font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
                  >
                    Submit Authorized Devnet Tx
                  </button>
                ) : null}

                {latestTx?.status !== "confirmed" && latestTx?.status !== "submitted" ? (
                  <button
                    type="button"
                    disabled={running}
                    onClick={handleRejectDirect}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Cancel / Reject</span>
                  </button>
                ) : null}
              </>
            ) : null}

            {latestTx?.explorerUrl ? (
              <a
                href={latestTx.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono text-[11px] text-emerald-200"
              >
                <span>Solana Devnet Explorer</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>

        {/* Policy Scorecard */}
        {policyEvaluation ? (
          <div className="mt-4 rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono font-semibold text-slate-200">
                Deterministic Rule Evaluation (Policy v{policyEvaluation.policyVersion})
              </span>
              <StatusBadge value={policyEvaluation.decision} />
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {policyEvaluation.rules.map((r) => (
                <div
                  key={r.rule}
                  className={`rounded border px-2.5 py-1.5 font-mono text-[11px] ${
                    r.passed
                      ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-200"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  <span className="font-semibold">{r.rule}</span>: {r.actual} (limit {r.limit})
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Recorded Human Votes */}
        {bundle.votes.length > 0 ? (
          <div className="mt-4 space-y-2">
            <p className="font-semibold text-slate-300">Signed Member Votes ({bundle.votes.length})</p>
            <ul className="space-y-1.5">
              {bundle.votes.map((v) => (
                <li
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2 font-mono text-[11px]"
                >
                  <span>
                    {v.displayName ?? v.walletAddress ?? v.memberId} ({v.memberRole ?? "member"})
                  </span>
                  <div className="flex items-center gap-2">
                    <StatusBadge value={v.decision} />
                    <span className="text-slate-400">{v.comment}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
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
