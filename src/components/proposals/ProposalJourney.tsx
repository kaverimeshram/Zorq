import { ExternalLink } from "lucide-react";
import type { CommitteeProposalBundle } from "@/types/domain";

type StepState = "done" | "current" | "blocked" | "waiting";

interface Step {
  title: string;
  who: string;
  state: StepState;
  detail: string;
  href?: string | null;
}

const DOT: Record<StepState, string> = {
  done: "border-positive bg-positive text-white",
  current: "border-ember bg-ember/15 text-ember-ink",
  blocked: "border-danger bg-danger/15 text-danger",
  waiting: "border-line-strong bg-sunk text-ink-3",
};

const LABEL: Record<StepState, string> = {
  done: "Done",
  current: "Now",
  blocked: "Stopped",
  waiting: "Not yet",
};

export function buildJourney(bundle: CommitteeProposalBundle): Step[] {
  const { proposal, evidenceSnapshots, agentReports, riskAssessment, approvalRequest } = bundle;
  const tx = bundle.transactions[0] ?? null;
  const analyst = agentReports.find((r) => r.agentType === "analyst");
  const coingeckoFigures = evidenceSnapshots.filter((e) => e.source === "coingecko").length;
  const riskStopped = proposal.status === "blocked_by_risk" || proposal.status === "needs_more_data";
  const rejected = proposal.status === "rejected";
  const auto = proposal.status === "approved_auto" || tx?.executionMode === "restricted_auto";
  const executed = tx?.status === "confirmed";
  const signed =
    auto || (approvalRequest ? approvalRequest.collectedSigners >= approvalRequest.requiredSigners : false);

  const steps: Step[] = [
    {
      title: "Market data",
      who: "Scout + CoinGecko",
      state: evidenceSnapshots.length > 0 ? "done" : "current",
      detail:
        evidenceSnapshots.length > 0
          ? `${coingeckoFigures} figures pulled from CoinGecko (price, liquidity, holders, security).`
          : "Collecting live CoinGecko data.",
    },
    {
      title: "Research",
      who: "Analyst agent",
      state: analyst ? "done" : evidenceSnapshots.length > 0 ? "current" : "waiting",
      detail: analyst
        ? `Recommends "${analyst.recommendation}" at ${Math.round(analyst.confidence * 100)}% confidence, citing the data above.`
        : "Writes a thesis where every number cites its source.",
    },
    {
      title: "Challenge",
      who: "Risk agent",
      state: riskAssessment ? (riskStopped ? "blocked" : "done") : analyst ? "current" : "waiting",
      detail: riskAssessment
        ? riskStopped
          ? `Stopped it (${riskAssessment.decision}, risk ${riskAssessment.riskScore}/100).`
          : `Let it through (${riskAssessment.decision}, risk ${riskAssessment.riskScore}/100).`
        : "Independently tries to find reasons not to trade.",
    },
    {
      title: "Rules",
      who: "Policy engine (code)",
      state: riskStopped
        ? "waiting"
        : approvalRequest || auto
          ? "done"
          : riskAssessment
            ? "current"
            : "waiting",
      detail: auto
        ? `$${proposal.proposedAmountUsd.toFixed(2)} fits the agent's own mandate, so no signature is needed.`
        : approvalRequest
          ? `$${proposal.proposedAmountUsd.toFixed(2)} needs ${approvalRequest.requiredSigners} human signature${
              approvalRequest.requiredSigners === 1 ? "" : "s"
            } under policy v${bundle.policyVersion.version}.`
          : "Checks size, daily limit, reserve and price freshness. Not AI: fixed rules.",
    },
    {
      title: "People sign",
      who: "Chair / Signer wallets",
      state: rejected ? "blocked" : signed ? "done" : approvalRequest ? "current" : "waiting",
      detail: rejected
        ? "The committee rejected it."
        : auto
          ? "Skipped: inside the agent's mandate."
          : approvalRequest
            ? `${approvalRequest.collectedSigners} of ${approvalRequest.requiredSigners} signatures collected.`
            : "Humans approve with their wallet; agents never hold the treasury keys.",
    },
    {
      title: "Vault moves",
      who: "Squads multisig on Solana",
      state: executed ? "done" : tx?.status === "failed" ? "blocked" : signed && !rejected ? "current" : "waiting",
      detail: executed
        ? `Confirmed on Solana Devnet: $${tx!.amountUsd.toFixed(2)} of test USDC left the Squads vault.`
        : tx?.status === "failed"
          ? tx.errorMessage ?? "The transaction failed."
          : "The Squads vault sends funds only after the steps above pass.",
      href: executed ? tx?.explorerUrl : null,
    },
  ];
  return steps;
}

export function ProposalJourney({ bundle }: { bundle: CommitteeProposalBundle }) {
  const steps = buildJourney(bundle);
  return (
    <section className="rounded-2xl border border-line k-surface p-5" aria-label="Proposal journey">
      <h2 className="font-display text-lg font-bold text-ink">Where this proposal is</h2>
      <p className="mt-1 text-xs text-ink-2">
        Every trade idea goes through the same six steps. Money only moves at the last one.
      </p>
      <ol className="mt-4 grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {steps.map((s, i) => (
          <li key={s.title} className="min-w-0 rounded-xl border border-line bg-sunk/50 p-3 text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${DOT[s.state]}`}
              >
                {i + 1}
              </span>
              <span className="font-semibold text-ink">{s.title}</span>
              <span className="ml-auto text-[10px] uppercase tracking-wide text-ink-3">{LABEL[s.state]}</span>
            </div>
            <p className="mt-1 text-[11px] text-ink-3">{s.who}</p>
            <p className="mt-2 text-ink-2">{s.detail}</p>
            {s.href ? (
              <a
                href={s.href}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-positive hover:underline"
              >
                View on Solana Explorer <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
