"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { CheckCircle2, HelpCircle, ShieldCheck, Users, XCircle } from "lucide-react";
import { StatusBadge } from "@/components/committee/StatusBadge";
import { signCommitteeActionHeaders } from "@/lib/auth/client-sign";
import {
  ProposalVoteBodySchema,
  UpsertMemberBodySchema,
} from "@/lib/schemas/request-schemas";
import type {
  ApprovalRequestRecord,
  Committee,
  Member,
  ProposalSummary,
  SquadsMultisigStatus,
  TreasuryPolicy,
} from "@/types/domain";

interface GovernanceClientProps {
  committee: Committee;
  initialPolicy: TreasuryPolicy;
  initialMembers: Member[];
  initialApprovals: ApprovalRequestRecord[];
  initialProposals: ProposalSummary[];
  initialSquads: SquadsMultisigStatus;
}

export function GovernanceClient({
  committee,
  initialPolicy,
  initialMembers,
  initialApprovals,
  initialProposals,
  initialSquads,
}: GovernanceClientProps) {
  const { publicKey, signMessage } = useWallet();
  const [policy, setPolicy] = useState<TreasuryPolicy>(initialPolicy);
  const [members, setMembers] = useState<Member[]>(initialMembers);
  const [approvals, setApprovals] = useState<ApprovalRequestRecord[]>(initialApprovals);
  const [proposals, setProposals] = useState<ProposalSummary[]>(initialProposals);
  const [squads, setSquads] = useState<SquadsMultisigStatus>(initialSquads);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [voteComment, setVoteComment] = useState("Approved after reviewing CoinGecko & Risk evidence.");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Manage committee member (Chair signed)
  const [memberWallet, setMemberWallet] = useState("");
  const [memberName, setMemberName] = useState("");
  const [memberRole, setMemberRole] = useState<Member["role"]>("signer");
  const [savingMember, setSavingMember] = useState(false);

  const proposalById = new Map(proposals.map((p) => [p.id, p]));
  const activeMember = publicKey
    ? members.find((m) => m.isActive && m.walletAddress === publicKey.toBase58()) ?? null
    : null;

  async function refreshGovernance() {
    const res = await fetch("/api/governance", { cache: "no-store" });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(err.error?.message ?? "Failed to reload governance state.");
    }
    const json = (await res.json()) as {
      activePolicy?: TreasuryPolicy;
      members: Member[];
      approvalRequests: ApprovalRequestRecord[];
      proposals: ProposalSummary[];
      squadsStatus: SquadsMultisigStatus;
    };
    if (json.activePolicy) setPolicy(json.activePolicy);
    setMembers(json.members);
    setApprovals(json.approvalRequests);
    setProposals(json.proposals);
    setSquads(json.squadsStatus);
  }

  async function handleVote(
    proposalId: string,
    decision: "approve" | "reject" | "request_research"
  ) {
    setBusyId(proposalId);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const preflight = ProposalVoteBodySchema.safeParse({
        decision,
        comment: voteComment.trim() || `Governance vote: ${decision}`,
      });
      if (!preflight.success) {
        const issue = preflight.error.issues[0];
        throw new Error(issue?.message ?? "Invalid governance vote payload.");
      }
      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId: committee.id,
        action: "VOTE_PROPOSAL",
        targetId: proposalId,
        rawBody: bodyStr,
      });

      const res = await fetch(`/api/proposals/${proposalId}/vote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...headers,
        },
        body: bodyStr,
      });
      const json = (await res.json()) as {
        proposalStatus?: string;
        collectedApprovals?: number;
        requiredSigners?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Vote submission rejected");
      }

      await refreshGovernance();
      setFeedback(
        `Vote "${decision}" recorded (${json.collectedApprovals ?? 0}/${json.requiredSigners ?? 1}). Status: ${json.proposalStatus}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to submit signed vote");
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpsertMember(e: React.FormEvent) {
    e.preventDefault();
    setSavingMember(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const targetWallet = memberWallet.trim();
      const preflight = UpsertMemberBodySchema.safeParse({
        walletAddress: targetWallet,
        displayName: memberName.trim(),
        role: memberRole,
        isActive: true,
      });
      if (!preflight.success) {
        const issue = preflight.error.issues[0];
        throw new Error(
          `${issue?.path.join(".") || "member"}: ${issue?.message ?? "Invalid member fields"}`
        );
      }
      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId: committee.id,
        action: "MANAGE_MEMBER",
        targetId: targetWallet,
        rawBody: bodyStr,
      });

      const res = await fetch("/api/committee/members", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...headers,
        },
        body: bodyStr,
      });
      const json = (await res.json()) as { member?: Member; error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Failed to update committee member");
      }
      await refreshGovernance();
      setMemberWallet("");
      setMemberName("");
      setFeedback(`Updated member ${json.member?.displayName ?? targetWallet} (${memberRole}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save committee member");
    } finally {
      setSavingMember(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">
            Committee Governance &amp; Quorum
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Ed25519 wallet-signed human approvals, deterministic policy quorum tiers, and Squads v4
            Devnet multisig status.
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] px-3.5 py-2 text-xs">
          <span className="text-slate-400">Connected Signer: </span>
          {publicKey ? (
            <span className="font-mono text-emerald-300">
              {activeMember
                ? `${activeMember.displayName} (${activeMember.role.toUpperCase()})`
                : `${publicKey.toBase58().slice(0, 6)}... (Not on roster)`}
            </span>
          ) : (
            <span className="font-mono text-amber-300">Wallet disconnected</span>
          )}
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

      {feedback ? (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {feedback}
        </div>
      ) : null}

      {/* Top governance metrics + Squads v4 Status */}
      <section className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
          <div className="flex items-center gap-2 text-slate-200">
            <ShieldCheck className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <h2 className="font-semibold">Squads v4 Multisig (Devnet)</h2>
          </div>
          <p className="mt-2 font-mono text-sm font-bold text-slate-100">
            Status: {squads.status.toUpperCase()}
          </p>
          <dl className="mt-3 space-y-1.5 font-mono text-[11px] text-slate-400">
            <div className="flex justify-between gap-2">
              <dt>Multisig PDA</dt>
              <dd className="truncate text-slate-200">
                {squads.multisigAddress ?? "Unconfigured"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Vault Index #0</dt>
              <dd className="truncate text-slate-200">{squads.vaultPda ?? "Unavailable"}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>On-Chain Threshold</dt>
              <dd className="text-slate-200">
                {squads.threshold !== null
                  ? `${squads.threshold} / ${squads.membersCount ?? "?"}`
                  : "Unavailable"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Tx Index</dt>
              <dd className="text-slate-200">{squads.transactionIndex ?? "Unavailable"}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-400">{squads.note}</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
          <h2 className="font-semibold text-slate-100">
            Deterministic Autonomy Tiers (Policy v{policy.version})
          </h2>
          <ul className="mt-3 space-y-2 text-[11px] text-slate-300">
            <li className="rounded-lg border border-slate-800 bg-[#0d1322] p-2.5">
              <span className="font-mono font-semibold text-sky-300">small_auto</span> · ≤ $
              {policy.smallAutoLimitUsd} USD ·{" "}
              {policy.autoExecutionEnabled
                ? "Auto execution enabled (0 signers)"
                : "Requires 1 human signer (auto off)"}
            </li>
            <li className="rounded-lg border border-slate-800 bg-[#0d1322] p-2.5">
              <span className="font-mono font-semibold text-amber-300">medium_chair</span> · ≤ $
              {policy.mediumChairLimitUsd} USD · Requires 1 Chair/Signer approval
            </li>
            <li className="rounded-lg border border-slate-800 bg-[#0d1322] p-2.5">
              <span className="font-mono font-semibold text-emerald-300">large_multisig</span> · &gt; $
              {policy.mediumChairLimitUsd} USD · Requires 2 independent signers
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
          <div className="flex items-center gap-2 text-slate-200">
            <Users className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="font-semibold">Committee Roster ({members.length})</h2>
          </div>
          {members.length === 0 ? (
            <p className="mt-3 text-[11px] text-amber-300">
              No active members seeded yet. Apply supabase/seed.sql or register Chair wallet below.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {members.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-100">{m.displayName}</p>
                    <p className="truncate font-mono text-[10px] text-slate-400">
                      {m.walletAddress}
                    </p>
                  </div>
                  <StatusBadge value={m.role} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Approval Queue */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Governance Approval Requests ({approvals.length})
          </h2>
          <input
            type="text"
            value={voteComment}
            onChange={(e) => setVoteComment(e.target.value)}
            placeholder="Comment recorded with wallet vote..."
            aria-label="Vote rationale comment"
            className="w-full max-w-sm rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        {approvals.length === 0 ? (
          <p className="mt-4 text-xs text-slate-400">
            No governance approval requests queued yet. Run the committee workflow in Committee Room
            to generate an investment proposal.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {approvals.map((req) => {
              const prop = proposalById.get(req.proposalId);
              const isBusy = busyId === req.proposalId;
              return (
                <article
                  key={req.id}
                  className="rounded-xl border border-slate-800 bg-[#0d1322] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/proposals/${req.proposalId}`}
                          className="font-semibold text-slate-100 hover:text-sky-300"
                        >
                          {prop
                            ? `${prop.tokenName} (${prop.tokenSymbol})`
                            : `Proposal ${req.proposalId.slice(0, 8)}`}
                        </Link>
                        <StatusBadge value={req.status} />
                        <StatusBadge value={req.policyDecision} />
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-slate-400">
                        Amount ${req.requestedAmountUsd.toFixed(2)} · Tier {req.autonomyTier} ·
                        Signers {req.collectedSigners}/{req.requiredSigners}
                      </p>
                    </div>

                    {req.status === "pending" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleVote(req.proposalId, "approve")}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Sign &amp; Approve</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleVote(req.proposalId, "request_research")}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                        >
                          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Request Research</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleVote(req.proposalId, "reject")}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reject</span>
                        </button>
                      </div>
                    ) : (
                      <Link
                        href={`/proposals/${req.proposalId}`}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-[11px] text-sky-300 hover:border-sky-500/40"
                      >
                        Inspect Execution →
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Chair Member Administration */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <h2 className="text-sm font-semibold text-slate-100">
          Add or Update Committee Member (Chair Signature Required)
        </h2>
        <form onSubmit={handleUpsertMember} className="mt-4 grid gap-3 sm:grid-cols-4">
          <input
            type="text"
            required
            value={memberWallet}
            onChange={(e) => setMemberWallet(e.target.value)}
            placeholder="Solana Wallet Public Key"
            className="rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none sm:col-span-2"
          />
          <input
            type="text"
            required
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            placeholder="Display Name"
            className="rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <div className="flex gap-2">
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as Member["role"])}
              aria-label="Member role"
              className="flex-1 rounded-lg border border-slate-700 bg-[#0d1322] px-2.5 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="chair">chair</option>
              <option value="signer">signer</option>
              <option value="observer">observer</option>
            </select>
            <button
              type="submit"
              disabled={savingMember}
              className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
            >
              {savingMember ? "Signing..." : "Save"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
