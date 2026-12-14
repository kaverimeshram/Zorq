import type {
  AgentRecommendation,
  DataStatus,
  ProposalStatus,
  RiskClassification,
  RiskDecision,
} from "@/types/domain";

const STATUS_STYLE: Record<string, string> = {
  discovered: "border-ember/40 bg-ember/10 text-ember-ink",
  researching: "border-warning/40 bg-warning/10 text-warning",
  deliberated: "border-ember/40 bg-ember/10 text-ember-ink",
  needs_more_data: "border-warning/50 bg-warning/15 text-warning",
  blocked_by_risk: "border-danger/50 bg-danger/15 text-danger",
  awaiting_approval: "border-positive/40 bg-positive/10 text-positive",
  approved_auto: "border-positive/50 bg-positive/15 text-positive",
  approved: "border-positive/50 bg-positive/15 text-positive",
  executed: "border-positive/60 bg-positive/20 text-positive",
  rejected: "border-danger/50 bg-danger/15 text-danger",
  failed: "border-danger/60 bg-danger/10 text-danger",
  prepared: "border-ember/40 bg-ember/10 text-ember-ink",
  pending_signatures: "border-warning/40 bg-warning/10 text-warning",
  submitted: "border-ember/50 bg-ember/15 text-ember-ink",
  confirmed: "border-positive/50 bg-positive/15 text-positive",
  passed: "border-positive/50 bg-positive/15 text-positive",
  pending: "border-warning/40 bg-warning/10 text-warning",
  superseded: "border-line-strong bg-sunk text-ink-2",
  ALLOWED: "border-positive/50 bg-positive/15 text-positive",
  REQUIRES_HUMAN_APPROVAL: "border-warning/40 bg-warning/10 text-warning",
  REQUIRES_SECOND_APPROVAL: "border-ember/50 bg-ember/15 text-ember-ink",
  BLOCKED: "border-danger/50 bg-danger/15 text-danger",
  chair: "border-positive/40 bg-positive/10 text-positive",
  signer: "border-ember/40 bg-ember/10 text-ember-ink",
  observer: "border-line-strong bg-sunk text-ink-2",
  restricted_auto: "border-ember/40 bg-ember/10 text-ember-ink",
  squads_multisig: "border-analyst/40 bg-analyst/10 text-analyst",
  ACCEPT: "border-positive/50 bg-positive/15 text-positive",
  REJECT: "border-danger/50 bg-danger/15 text-danger",
  REQUEST_MORE_DATA: "border-warning/50 bg-warning/15 text-warning",
  available: "border-positive/40 bg-positive/10 text-positive",
  stale: "border-warning/50 bg-warning/15 text-warning",
  unavailable: "border-line-strong bg-sunk text-ink-2",
  low: "border-positive/40 bg-positive/10 text-positive",
  medium: "border-warning/40 bg-warning/10 text-warning",
  high: "border-ember/50 bg-ember/15 text-ember-ink",
  critical: "border-danger/60 bg-danger/20 text-danger",
  running: "border-ember/40 bg-ember/10 text-ember-ink",
  completed: "border-positive/40 bg-positive/10 text-positive",
  skipped: "border-line-strong bg-sunk text-ink-2",
  interrupted: "border-warning/40 bg-warning/10 text-warning",
  propose: "border-ember/40 bg-ember/10 text-ember-ink",
  investigate: "border-ember/40 bg-ember/10 text-ember-ink",
  approve: "border-positive/40 bg-positive/10 text-positive",
  caution: "border-warning/50 bg-warning/15 text-warning",
  reject: "border-danger/50 bg-danger/15 text-danger",
  needs_more_research: "border-warning/50 bg-warning/15 text-warning",
  ready_to_execute: "border-positive/40 bg-positive/10 text-positive",
  block: "border-danger/50 bg-danger/15 text-danger",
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
  const cls = STATUS_STYLE[value] ?? "border-line-strong bg-sunk text-ink-2";
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${cls}`}
    >
      {label ?? value}
    </span>
  );
}
