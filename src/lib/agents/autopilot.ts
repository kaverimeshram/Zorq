import { runFullCommitteePipeline } from "@/lib/agents/graph";
import { appendAuditEvent } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";
import {
  executeProposalTransaction,
  prepareProposalTransaction,
  simulateProposalTransaction,
} from "@/lib/solana/execution-service";
import { loadRestrictedExecutorKeypair } from "@/lib/solana/executor";

export type AutopilotOutcome =
  | "executed"
  | "escalated_to_humans"
  | "rejected_by_committee"
  | "blocked"
  | "failed";

export interface AutopilotRunResult {
  outcome: AutopilotOutcome;
  trigger: "schedule" | "manual";
  proposalId: string | null;
  tokenSymbol: string | null;
  amountUsd: number | null;
  terminalStatus: string | null;
  reason: string;
  signature: string | null;
  explorerUrl: string | null;
  startedAt: string;
  finishedAt: string;
}

const AUTOPILOT_ACTOR = "agent:autopilot";

/**
 * One autonomous committee cycle: Scout finds an opportunity in live CoinGecko data,
 * Analyst/Risk/Treasurer deliberate, the deterministic policy gate classifies it, and
 * only a trade inside the small autonomous mandate is executed without a human,
 * through the executor's Squads spending limit. Anything larger waits for signers.
 */
export async function runAutopilotCycle(trigger: "schedule" | "manual"): Promise<AutopilotRunResult> {
  const startedAt = new Date().toISOString();
  const overview = await getCommitteeOverview();
  const policy = overview.activePolicy;
  const executor = loadRestrictedExecutorKeypair();
  const actor = executor?.publicKey.toBase58() ?? AUTOPILOT_ACTOR;

  const finish = async (
    partial: Omit<AutopilotRunResult, "trigger" | "startedAt" | "finishedAt">
  ): Promise<AutopilotRunResult> => {
    const result: AutopilotRunResult = {
      ...partial,
      trigger,
      startedAt,
      finishedAt: new Date().toISOString(),
    };
    await appendAuditEvent({
      committeeId: overview.committee.id,
      proposalId: result.proposalId,
      eventType: "AUTOPILOT_RUN",
      actor: AUTOPILOT_ACTOR,
      eventData: { ...result },
    });
    return result;
  };

  let proposalId: string | null = null;
  let tokenSymbol: string | null = null;
  let amountUsd: number | null = null;
  let terminalStatus: string | null = null;

  try {
    const treasurySnapshot = await fetchTreasurySnapshot({
      multisigVaultAddress: overview.committee.treasuryAddress,
      restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
      stablecoinMint: overview.committee.baseStablecoinMint,
      knownTokens: policy.approvedTokens,
    });

    const out = await runFullCommitteePipeline({
      committeeId: overview.committee.id,
      policy,
      treasurySnapshot,
      coingecko: getCoinGeckoClient(),
      proposedAmountUsd: policy.autoExecutionEnabled ? policy.smallAutoLimitUsd : undefined,
      maxCandidates: 3,
      forceRefresh: true,
      // The agent may only act alone on allowlisted tokens; long-tail finds go to humans via manual scans.
      scoutScope: "allowlist",
    });
    proposalId = out.bundle.proposal.id;
    tokenSymbol = out.bundle.proposal.tokenSymbol;
    amountUsd = out.bundle.proposal.proposedAmountUsd;
    terminalStatus = out.terminalStatus;

    if (out.terminalStatus !== "approved_auto") {
      const waiting = out.terminalStatus === "awaiting_approval" || out.terminalStatus === "approved";
      return finish({
        outcome: out.terminalStatus === "rejected" ? "rejected_by_committee" : waiting ? "escalated_to_humans" : "blocked",
        proposalId,
        tokenSymbol,
        amountUsd,
        terminalStatus,
        reason: waiting
          ? `Outside the agent's mandate (auto limit $${policy.smallAutoLimitUsd}, auto-execution ${
              policy.autoExecutionEnabled ? "on" : "off"
            }); waiting for human signers.`
          : `Committee ended in "${out.terminalStatus}"; nothing executed.`,
        signature: null,
        explorerUrl: null,
      });
    }

    if (!executor) {
      return finish({
        outcome: "blocked",
        proposalId,
        tokenSymbol,
        amountUsd,
        terminalStatus,
        reason: "Approved inside the mandate, but no executor key is configured on the server.",
        signature: null,
        explorerUrl: null,
      });
    }

    const prepared = await prepareProposalTransaction({ proposalId, actor, feePayer: actor });
    const sim = await simulateProposalTransaction({
      proposalId,
      transactionId: prepared.transaction.id,
      actor,
    });
    if (!sim.simulation.passed) {
      return finish({
        outcome: "blocked",
        proposalId,
        tokenSymbol,
        amountUsd,
        terminalStatus,
        reason: `Devnet simulation failed: ${sim.simulation.errorMessage ?? "unknown error"}`,
        signature: null,
        explorerUrl: null,
      });
    }
    const executed = await executeProposalTransaction({
      proposalId,
      transactionId: prepared.transaction.id,
      actor,
    });
    return finish({
      outcome: "executed",
      proposalId,
      tokenSymbol,
      amountUsd,
      terminalStatus: "executed",
      reason: "Inside the agent's mandate: executed through the Squads spending limit without a human.",
      signature: executed.signature,
      explorerUrl: executed.explorerUrl,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Autopilot cycle failed";
    return finish({
      outcome: /refused|policy|BLOCKED/i.test(message) ? "blocked" : "failed",
      proposalId,
      tokenSymbol,
      amountUsd,
      terminalStatus,
      reason: message,
      signature: null,
      explorerUrl: null,
    });
  }
}
