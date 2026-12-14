import type {
  AgentRecommendation,
  DataStatus,
  ProposalStatus,
  RiskClassification,
  RiskDecision,
} from "@/types/domain";

const STATUS_STYLE: Record<string, string> = {
  discovered: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  researching: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  deliberated: "border-sky-500/40 bg-sky-500/10 text-sky-200",
  needs_more_data: "border-amber-500/50 bg-amber-500/15 text-amber-200",
  blocked_by_risk: "border-rose-500/50 bg-rose-500/15 text-rose-200",
  awaiting_approval: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  approved_auto: "border-emerald-500/50 bg-emerald-500/15 text-emerald-200",
  approved: "border-emerald-500/50 bg-emerald-500/15 text-emerald-200",
  executed: "border-emerald-500/60 bg-emerald-500/20 text-emerald-100",
  rejected: "border-rose-500/50 bg-rose-500/15 text-rose-200",
  failed: "border-rose-600/60 bg-rose-950/50 text-rose-200",
  prepared: "border-sky-500/40 bg-sky-500/10 text-sky-200",
  pending_signatures: "border-amber-500/40 bg-amber-500/10 text-amber-200",
  submitted: "border-sky-500/50 bg-sky-500/15 text-sky-200",
  confirmed: "border-emerald-500/50 bg-emerald-500/15 text-emerald-200",
  passed: "border-emerald-500/50 bg-emerald-500/15 text-emerald-200",
  pending: "border-amber-500/40 bg-amber-500/10 text-amber-200",
  superseded: "border-slate-600 bg-slate-800 text-slate-400",
  ALLOWED: "border-emerald-500/50 bg-emerald-500/15 text-emerald-200",
  REQUIRES_HUMAN_APPROVAL: "border-amber-500/40 bg-amber-500/10 text-amber-200",
  REQUIRES_SECOND_APPROVAL: "border-orange-500/50 bg-orange-500/15 text-orange-200",
  BLOCKED: "border-rose-500/50 bg-rose-500/15 text-rose-200",
  chair: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  signer: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  observer: "border-slate-700 bg-slate-800 text-slate-400",
  restricted_auto: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  squads_multisig: "border-purple-500/40 bg-purple-500/10 text-purple-300",
  ACCEPT: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
  REJECT: "border-rose-500/50 bg-rose-500/15 text-rose-300",
  REQUEST_MORE_DATA: "border-amber-500/50 bg-amber-500/15 text-amber-300",
  available: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  stale: "border-amber-500/50 bg-amber-500/15 text-amber-300",
  unavailable: "border-slate-600 bg-slate-800 text-slate-300",
  low: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  medium: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  high: "border-orange-500/50 bg-orange-500/15 text-orange-200",
  critical: "border-rose-500/60 bg-rose-500/20 text-rose-200",
  running: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  completed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  skipped: "border-slate-600 bg-slate-800 text-slate-300",
  interrupted: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  propose: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  investigate: "border-sky-500/40 bg-sky-500/10 text-sky-200",
  approve: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  caution: "border-amber-500/50 bg-amber-500/15 text-amber-200",
  reject: "border-rose-500/50 bg-rose-500/15 text-rose-200",
  needs_more_research: "border-amber-500/50 bg-amber-500/15 text-amber-200",
  ready_to_execute: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  block: "border-rose-500/50 bg-rose-500/15 text-rose-200",
};

export function StatusBadge({
  value,
  label,
}: {
  value:
    | ProposalStatus
    | RiskDecision
    | DataStatus
    | RiskClassification
    | AgentRecommendation
    | string;
  label?: string;
}) {
  const cls = STATUS_STYLE[value] ?? "border-slate-700 bg-slate-800 text-slate-300";
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${cls}`}
    >
      {label ?? value}
    </span>
  );
}
