import type { Connection } from "@solana/web3.js";
import { runAnalystAgent, type AnalystExecutionResult } from "@/lib/agents/analyst";
import type { StructuredModelInvoker } from "@/lib/agents/llm";
import { runRiskAgent, type RiskEvaluationResult } from "@/lib/agents/risk";
import { runScoutDiscovery } from "@/lib/agents/scout";
import { END, START, StateGraph, type GraphExecutionTraceEntry } from "@/lib/agents/state-graph";
import { runTreasurerAgent, type TreasurerPrepResult } from "@/lib/agents/treasurer";
import { appendAuditEvent } from "@/lib/db/audit";
import {
  clearVotesForProposal,
  createOrReplaceApprovalRequest,
  getDailySpentUsd,
  supersedePendingApprovalRequests,
} from "@/lib/db/governance-repo";
import {
  claimProposalForResearch,
  clearRiskAssessment,
  clearTreasurerProposal,
  completeAgentExecution,
  createAgentExecution,
  createProposalRecord,
  getCommitteeProposalBundle,
  insertAgentReport,
  listEvidenceSnapshots,
  updateProposalStatus,
  updateProposalTokenAddressIfUnavailable,
} from "@/lib/db/intelligence-repo";
import type { CoinGeckoClient } from "@/lib/market/coingecko";
import { classifyAutonomyTier as classifyAutonomyDetails } from "@/lib/policy/autonomy";
import { evaluateTreasuryPolicy } from "@/lib/policy/engine";
import type {
  AutonomyTier,
  CommitteeProposalBundle,
  EvidenceSnapshot,
  PolicyEvaluationResult,
  ProposalRecord,
  ProposalStatus,
  TreasuryPolicy,
  TreasurySnapshot,
} from "@/types/domain";

export const DELIBERABLE_STATUSES: ProposalStatus[] = [
  "discovered",
  "needs_more_data",
  "deliberated",
  "blocked_by_risk",
  "awaiting_approval",
  "failed",
];

export class InvalidProposalStateError extends Error {
  readonly code = "ERR_INVALID_STATE";
  readonly currentStatus: ProposalStatus;

  constructor(currentStatus: ProposalStatus, message: string) {
    super(message);
    this.name = "InvalidProposalStateError";
    this.currentStatus = currentStatus;
  }
}

export interface CommitteeWorkflowState extends Record<string, unknown> {
  committeeId: string;
  proposal: ProposalRecord;
  policy: TreasuryPolicy;
  treasurySnapshot: TreasurySnapshot;
  evidenceSnapshots: EvidenceSnapshot[];
  analystResult: AnalystExecutionResult | null;
  riskResult: RiskEvaluationResult | null;
  treasurerResult: TreasurerPrepResult | null;
  autonomyTier: AutonomyTier | null;
  policyAllowed: boolean;
  policyViolations: string[];
  policyEvaluation: PolicyEvaluationResult | null;
  terminalStatus: ProposalStatus;
  failureMessage: string | null;
  stepCounter: number;
}

export interface CommitteeWorkflowOutput {
  bundle: CommitteeProposalBundle;
  trace: GraphExecutionTraceEntry[];
  terminalStatus: ProposalStatus;
  policyEvaluation?: PolicyEvaluationResult | null;
}

export function classifyAutonomyTier(
  amountUsd: number,
  policy: TreasuryPolicy
): AutonomyTier {
  return classifyAutonomyDetails(amountUsd, policy).tier;
}

export function evaluateDeterministicPrePolicy(params: {
  proposal: ProposalRecord;
  policy: TreasuryPolicy;
  treasurySnapshot: TreasurySnapshot;
  riskDecision: "ACCEPT" | "REJECT" | "REQUEST_MORE_DATA";
  riskBlocking: boolean;
  riskViolations: string[];
}): {
  allowed: boolean;
  tier: AutonomyTier;
  violations: string[];
  nextStatus: "blocked_by_risk" | "needs_more_data" | "proceed_to_treasurer";
  reason: string;
} {
  const tier = classifyAutonomyTier(params.proposal.proposedAmountUsd, params.policy);
  const violations = [...params.riskViolations];

  if (params.proposal.proposedAmountUsd > params.policy.maxTradeSizeUsd) {
    if (!violations.includes("MAX_TRADE_SIZE_EXCEEDED")) {
      violations.push("MAX_TRADE_SIZE_EXCEEDED");
    }
  }

  if (params.riskBlocking || params.riskDecision === "REJECT" || violations.length > 0) {
    return {
      allowed: false,
      tier,
      violations,
      nextStatus: "blocked_by_risk",
      reason:
        violations.length > 0
          ? `Deterministic policy/risk gate blocked proposal: ${violations.join(", ")}`
          : "Risk Agent issued REJECT recommendation.",
    };
  }

  if (params.riskDecision === "REQUEST_MORE_DATA") {
    return {
      allowed: false,
      tier,
      violations,
      nextStatus: "needs_more_data",
      reason: "Risk Agent requested more evidence before Treasurer preparation.",
    };
  }

  return {
    allowed: true,
    tier,
    violations: [],
    nextStatus: "proceed_to_treasurer",
    reason: `Risk Agent returned ACCEPT and deterministic policy pre-checks passed (${tier}).`,
  };
}

export async function runDeliberationWorkflow(params: {
  proposal: ProposalRecord;
  policy: TreasuryPolicy;
  treasurySnapshot: TreasurySnapshot;
  coingecko: CoinGeckoClient;
  connection?: Connection;
  proposedAmountUsdOverride?: number;
  forceRefresh?: boolean;
  nowMs?: number;
  customInvoker?: StructuredModelInvoker;
}): Promise<CommitteeWorkflowOutput> {
  const claimResult = await claimProposalForResearch({
    proposalId: params.proposal.id,
    allowedFromStatuses: DELIBERABLE_STATUSES,
    policyVersionId: params.policy.id,
    proposedAmountUsd: params.proposedAmountUsdOverride,
    changedBy: "committee_workflow",
    reason:
      params.proposedAmountUsdOverride !== undefined
        ? `Started deliberation under Policy v${params.policy.version} with proposedAmountUsd=$${params.proposedAmountUsdOverride.toFixed(2)}`
        : `LangGraph committee workflow started Analyst due diligence under Policy v${params.policy.version}`,
  });

  if (!claimResult.claimed) {
    throw new InvalidProposalStateError(
      claimResult.currentStatus,
      `Proposal in status '${claimResult.currentStatus}' cannot enter deliberation.`
    );
  }

  let workingProposal = claimResult.proposal;
  // Remove stale downstream risk, treasurer, vote & pending approval records before running fresh deliberation
  await Promise.all([
    clearRiskAssessment(workingProposal.id),
    clearTreasurerProposal(workingProposal.id),
    clearVotesForProposal(workingProposal.id),
    supersedePendingApprovalRequests(workingProposal.id),
  ]);

  const existingBundle = await getCommitteeProposalBundle(workingProposal.id);
  const baseStepOffset = existingBundle?.agentExecutions.length ?? 0;
  const priorAttemptCount =
    existingBundle?.agentExecutions.filter((e) => e.agentType === "analyst").length ?? 0;
  const attemptNumber = priorAttemptCount + 1;

  const graph = new StateGraph<CommitteeWorkflowState>();

  graph.addNode("analyst", async (state) => {
    const stepOrder = state.stepCounter + 1;
    const exec = await createAgentExecution({
      committeeId: state.committeeId,
      proposalId: state.proposal.id,
      threadId: state.proposal.threadId,
      agentType: "analyst",
      stepOrder,
      attempt: attemptNumber,
      modelId: "pending",
      inputSummary: {
        coingeckoId: state.proposal.coingeckoId,
        proposedAmountUsd: state.proposal.proposedAmountUsd,
        policyVersion: state.policy.version,
      },
    });

    try {
      const analystResult = await runAnalystAgent({
        proposal: state.proposal,
        coingecko: params.coingecko,
        connection: params.connection,
        forceRefresh: params.forceRefresh,
        customInvoker: params.customInvoker,
      });

      if (
        analystResult.discoveredSolanaMint &&
        state.proposal.tokenAddress.startsWith("unavailable:")
      ) {
        await updateProposalTokenAddressIfUnavailable(
          state.proposal.id,
          analystResult.discoveredSolanaMint
        );
        state.proposal.tokenAddress = analystResult.discoveredSolanaMint;
      }

      await completeAgentExecution({
        id: exec.id,
        status: "completed",
        modelId: analystResult.modelId,
        outputSummary: {
          provider: analystResult.provider,
          latencyMs: analystResult.latencyMs,
          tokenUsage: analystResult.tokenUsage,
          recommendation: analystResult.output.recommendation,
          confidence: analystResult.output.confidence,
          evidenceCount: analystResult.evidenceSnapshots.length,
          unavailableDataFields: analystResult.output.unavailableDataFields,
        },
      });

      await appendAuditEvent({
        committeeId: state.committeeId,
        proposalId: state.proposal.id,
        eventType: "ANALYST_REPORT_CREATED",
        actor: "analyst",
        eventData: {
          reportId: analystResult.report.id,
          modelId: analystResult.modelId,
          recommendation: analystResult.output.recommendation,
          evidenceIds: analystResult.evidenceSnapshots.map((e) => e.id),
        },
      });

      return {
        proposal: state.proposal,
        analystResult,
        evidenceSnapshots: analystResult.evidenceSnapshots,
        stepCounter: stepOrder,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Analyst execution failed";
      await clearRiskAssessment(state.proposal.id);
      await completeAgentExecution({
        id: exec.id,
        status: "failed",
        outputSummary: null,
        errorMessage: message,
      });
      await updateProposalStatus({
        proposalId: state.proposal.id,
        toStatus: "failed",
        changedBy: "analyst",
        reason: `Analyst failed: ${message}`,
        blockedReason: message,
      });
      await appendAuditEvent({
        committeeId: state.committeeId,
        proposalId: state.proposal.id,
        eventType: "AGENT_OUTPUT_INVALID",
        actor: "analyst",
        eventData: { error: message },
      });
      return {
        failureMessage: message,
        terminalStatus: "failed",
        stepCounter: stepOrder,
      };
    }
  });

  graph.addNode("risk", async (state) => {
    const stepOrder = state.stepCounter + 1;
    const exec = await createAgentExecution({
      committeeId: state.committeeId,
      proposalId: state.proposal.id,
      threadId: state.proposal.threadId,
      agentType: "risk",
      stepOrder,
      attempt: attemptNumber,
      modelId: "pending",
      inputSummary: {
        evidenceCount: state.evidenceSnapshots.length,
        policyVersion: state.policy.version,
      },
    });

    try {
      const analyst = state.analystResult!;
      const riskResult = await runRiskAgent({
        proposal: state.proposal,
        policy: state.policy,
        evidenceSnapshots: state.evidenceSnapshots,
        treasurySnapshot: state.treasurySnapshot,
        analystSummaryClaims: analyst.output.citedClaims,
        analystThesisOnly: analyst.output.thesisSummary,
        nowMs: params.nowMs,
        customInvoker: params.customInvoker,
      });

      await completeAgentExecution({
        id: exec.id,
        status: "completed",
        modelId: riskResult.modelId,
        outputSummary: {
          provider: riskResult.provider,
          latencyMs: riskResult.latencyMs,
          tokenUsage: riskResult.tokenUsage,
          decision: riskResult.output.decision,
          classification: riskResult.output.classification,
          riskScore: riskResult.output.riskScore,
          objectionsCount: riskResult.output.objections.length,
          policyViolations: riskResult.output.policyViolations,
        },
      });

      await appendAuditEvent({
        committeeId: state.committeeId,
        proposalId: state.proposal.id,
        eventType: "RISK_ASSESSMENT_CREATED",
        actor: "risk",
        eventData: {
          assessmentId: riskResult.assessment.id,
          modelId: riskResult.modelId,
          decision: riskResult.output.decision,
          classification: riskResult.output.classification,
          isBlocking: riskResult.assessment.isBlocking,
          policyViolations: riskResult.output.policyViolations,
        },
      });

      return {
        riskResult,
        stepCounter: stepOrder,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Risk Agent execution failed";
      await clearRiskAssessment(state.proposal.id);
      await completeAgentExecution({
        id: exec.id,
        status: "failed",
        outputSummary: null,
        errorMessage: message,
      });
      await updateProposalStatus({
        proposalId: state.proposal.id,
        toStatus: "failed",
        changedBy: "risk",
        reason: `Risk Agent failed: ${message}`,
        blockedReason: message,
      });
      await appendAuditEvent({
        committeeId: state.committeeId,
        proposalId: state.proposal.id,
        eventType: "AGENT_OUTPUT_INVALID",
        actor: "risk",
        eventData: { error: message },
      });
      return {
        failureMessage: message,
        terminalStatus: "failed",
        stepCounter: stepOrder,
      };
    }
  });

  graph.addNode("policy_gate", async (state) => {
    const stepOrder = state.stepCounter + 1;
    const risk = state.riskResult!;
    const gate = evaluateDeterministicPrePolicy({
      proposal: state.proposal,
      policy: state.policy,
      treasurySnapshot: state.treasurySnapshot,
      riskDecision: risk.output.decision,
      riskBlocking: risk.assessment.isBlocking,
      riskViolations: risk.output.policyViolations,
    });

    const exec = await createAgentExecution({
      committeeId: state.committeeId,
      proposalId: state.proposal.id,
      threadId: state.proposal.threadId,
      agentType: "policy_gate",
      stepOrder,
      attempt: attemptNumber,
      modelId: "deterministic:policy-gate-v1",
      inputSummary: {
        riskDecision: risk.output.decision,
        proposedAmountUsd: state.proposal.proposedAmountUsd,
        policyVersion: state.policy.version,
      },
    });

    if (gate.nextStatus !== "proceed_to_treasurer") {
      await clearTreasurerProposal(state.proposal.id);
      const updated = await updateProposalStatus({
        proposalId: state.proposal.id,
        toStatus: gate.nextStatus,
        changedBy: "policy_gate",
        reason: gate.reason,
        autonomyTier: gate.tier,
        blockedReason: gate.nextStatus === "blocked_by_risk" ? gate.reason : null,
      });

      await completeAgentExecution({
        id: exec.id,
        status: "completed",
        outputSummary: {
          allowed: false,
          tier: gate.tier,
          nextStatus: gate.nextStatus,
          violations: gate.violations,
        },
      });

      return {
        proposal: updated,
        autonomyTier: gate.tier,
        policyAllowed: false,
        policyViolations: gate.violations,
        terminalStatus: gate.nextStatus,
        stepCounter: stepOrder,
      };
    }

    const updated = await updateProposalStatus({
      proposalId: state.proposal.id,
      toStatus: "deliberated",
      changedBy: "policy_gate",
      reason: gate.reason,
      autonomyTier: gate.tier,
      blockedReason: null,
    });

    await completeAgentExecution({
      id: exec.id,
      status: "completed",
      outputSummary: {
        allowed: true,
        tier: gate.tier,
        nextStatus: "treasurer",
      },
    });

    return {
      proposal: updated,
      autonomyTier: gate.tier,
      policyAllowed: true,
      policyViolations: [],
      terminalStatus: "deliberated",
      stepCounter: stepOrder,
    };
  });

  graph.addNode("treasurer", async (state) => {
    const stepOrder = state.stepCounter + 1;
    const exec = await createAgentExecution({
      committeeId: state.committeeId,
      proposalId: state.proposal.id,
      threadId: state.proposal.threadId,
      agentType: "treasurer",
      stepOrder,
      attempt: attemptNumber,
      modelId: "pending",
      inputSummary: {
        autonomyTier: state.autonomyTier,
        proposedAmountUsd: state.proposal.proposedAmountUsd,
      },
    });

    try {
      const treasurerResult = await runTreasurerAgent({
        proposal: state.proposal,
        policy: state.policy,
        riskAssessment: state.riskResult!.assessment,
        coingecko: params.coingecko,
        treasurySnapshot: state.treasurySnapshot,
        nowMs: params.nowMs,
        customInvoker: params.customInvoker,
      });

      const dailySpentUsd = await getDailySpentUsd(state.committeeId);
      const existingTokenUsd =
        (state.treasurySnapshot.multisigVault.tokens.find(
          (t) => t.mint === state.proposal.tokenAddress
        )?.usdValue ?? 0) +
        (state.treasurySnapshot.restrictedExecutionAccount.tokens.find(
          (t) => t.mint === state.proposal.tokenAddress
        )?.usdValue ?? 0);

      let policyEval: PolicyEvaluationResult | null = null;
      let finalStatus: ProposalStatus =
        treasurerResult.output.recommendation === "block"
          ? "blocked_by_risk"
          : "awaiting_approval";
      let blockingReason: string | null = treasurerResult.output.blockingReason;

      if (treasurerResult.output.recommendation !== "block") {
        policyEval = evaluateTreasuryPolicy({
          amountUsd: treasurerResult.output.proposedAllocationUsd,
          network: state.treasurySnapshot.network,
          tokenAddress: state.proposal.tokenAddress,
          coingeckoId: state.proposal.coingeckoId,
          routeId: treasurerResult.output.routeId,
          policy: state.policy,
          treasurySnapshot: state.treasurySnapshot,
          dailySpentUsd,
          riskAssessment: state.riskResult!.assessment,
          marketPriceUsd: treasurerResult.treasurerProposal.marketPriceUsd,
          marketPriceObservedAt:
            treasurerResult.treasurerProposal.marketPriceObservedAt ??
            treasurerResult.spotEvidence.observedAt,
          slippageBps: treasurerResult.treasurerProposal.estimatedSlippageBps,
          existingTokenUsd,
          nowMs: params.nowMs,
        });

        await appendAuditEvent({
          committeeId: state.committeeId,
          proposalId: state.proposal.id,
          eventType: "POLICY_EVALUATED",
          actor: "policy_engine",
          eventData: {
            decision: policyEval.decision,
            tier: policyEval.tier,
            requiredSigners: policyEval.requiredSigners,
            policyVersion: policyEval.policyVersion,
            violations: policyEval.violations,
            evaluatedAt: policyEval.evaluatedAt,
          },
        });

        if (policyEval.decision === "BLOCKED") {
          finalStatus = "blocked_by_risk";
          blockingReason = policyEval.rules
            .filter((r) => !r.passed)
            .map((r) => `${r.rule}: ${r.message}`)
            .join(" ");
        } else if (policyEval.decision === "ALLOWED") {
          finalStatus = "approved_auto";
          await createOrReplaceApprovalRequest({
            committeeId: state.committeeId,
            proposalId: state.proposal.id,
            policyVersionId: state.policy.id,
            autonomyTier: policyEval.tier,
            requiredSigners: 0,
            requestedAmountUsd: treasurerResult.output.proposedAllocationUsd,
            policyDecision: policyEval.decision,
            policyReasons: policyEval.rules.map((r) => `${r.rule}: ${r.message}`),
          });
        } else {
          finalStatus = "awaiting_approval";
          await createOrReplaceApprovalRequest({
            committeeId: state.committeeId,
            proposalId: state.proposal.id,
            policyVersionId: state.policy.id,
            autonomyTier: policyEval.tier,
            requiredSigners: policyEval.requiredSigners,
            requestedAmountUsd: treasurerResult.output.proposedAllocationUsd,
            policyDecision: policyEval.decision,
            policyReasons: policyEval.rules.map((r) => `${r.rule}: ${r.message}`),
          });
        }
      }

      const effectiveTier = policyEval?.tier ?? state.autonomyTier;
      const statusReason =
        finalStatus === "blocked_by_risk"
          ? blockingReason ?? "Blocked by Treasurer or deterministic Policy Engine."
          : finalStatus === "approved_auto"
            ? `Deterministic policy APPROVED small_auto $${treasurerResult.output.proposedAllocationUsd.toFixed(
                2
              )} trade under Policy v${state.policy.version}.`
            : `Treasurer prepared $${treasurerResult.output.proposedAllocationUsd.toFixed(
                2
              )} proposal; deterministic Policy Engine requires ${
                policyEval?.requiredSigners ?? 1
              } human signer(s) (${effectiveTier}).`;

      const updated = await updateProposalStatus({
        proposalId: state.proposal.id,
        toStatus: finalStatus,
        changedBy: "treasurer",
        reason: statusReason,
        autonomyTier: effectiveTier,
        blockedReason: finalStatus === "blocked_by_risk" ? blockingReason : null,
      });

      await completeAgentExecution({
        id: exec.id,
        status: "completed",
        modelId: treasurerResult.modelId,
        outputSummary: {
          provider: treasurerResult.provider,
          latencyMs: treasurerResult.latencyMs,
          tokenUsage: treasurerResult.tokenUsage,
          recommendation: treasurerResult.output.recommendation,
          proposedAllocationUsd: treasurerResult.output.proposedAllocationUsd,
          swapQuoteStatus: treasurerResult.output.swapQuoteStatus,
          policyDecision: policyEval?.decision ?? "BLOCKED",
          finalStatus,
        },
      });

      await appendAuditEvent({
        committeeId: state.committeeId,
        proposalId: state.proposal.id,
        eventType: "TREASURER_PROPOSAL_PREPARED",
        actor: "treasurer",
        eventData: {
          treasurerProposalId: treasurerResult.treasurerProposal.id,
          modelId: treasurerResult.modelId,
          proposedAllocationUsd: treasurerResult.output.proposedAllocationUsd,
          swapQuoteStatus: treasurerResult.output.swapQuoteStatus,
          policyDecision: policyEval?.decision ?? null,
          finalStatus,
        },
      });

      return {
        proposal: updated,
        treasurerResult,
        autonomyTier: effectiveTier,
        policyEvaluation: policyEval,
        policyAllowed: policyEval ? policyEval.decision !== "BLOCKED" : false,
        policyViolations: policyEval?.violations ?? [],
        terminalStatus: finalStatus,
        stepCounter: stepOrder,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Treasurer execution failed";
      await completeAgentExecution({
        id: exec.id,
        status: "failed",
        outputSummary: null,
        errorMessage: message,
      });
      await updateProposalStatus({
        proposalId: state.proposal.id,
        toStatus: "failed",
        changedBy: "treasurer",
        reason: `Treasurer failed: ${message}`,
        blockedReason: message,
      });
      await appendAuditEvent({
        committeeId: state.committeeId,
        proposalId: state.proposal.id,
        eventType: "AGENT_OUTPUT_INVALID",
        actor: "treasurer",
        eventData: { error: message },
      });
      return {
        failureMessage: message,
        terminalStatus: "failed",
        stepCounter: stepOrder,
      };
    }
  });

  graph.addEdge(START, "analyst");
  graph.addConditionalEdges("analyst", (s) => (s.failureMessage ? END : "risk"));
  graph.addConditionalEdges("risk", (s) => (s.failureMessage ? END : "policy_gate"));
  graph.addConditionalEdges("policy_gate", (s) =>
    s.policyAllowed ? "treasurer" : END
  );
  graph.addEdge("treasurer", END);

  const { state, trace } = await graph.invoke({
    committeeId: workingProposal.committeeId,
    proposal: workingProposal,
    policy: params.policy,
    treasurySnapshot: params.treasurySnapshot,
    evidenceSnapshots: [],
    analystResult: null,
    riskResult: null,
    treasurerResult: null,
    autonomyTier: null,
    policyAllowed: false,
    policyViolations: [],
    policyEvaluation: null,
    terminalStatus: "researching",
    failureMessage: null,
    stepCounter: baseStepOffset,
  });

  workingProposal = state.proposal;
  const bundle = await getCommitteeProposalBundle(workingProposal.id);
  if (!bundle) {
    throw new Error(`Proposal ${workingProposal.id} disappeared during workflow execution`);
  }

  return {
    bundle,
    trace,
    terminalStatus: state.terminalStatus,
    policyEvaluation: state.policyEvaluation,
  };
}

export async function recordScoutProposalReport(params: {
  proposal: ProposalRecord;
  modelId?: string;
  signalType?: string;
  marketSnapshot?: Record<string, unknown>;
  evidenceIds?: string[];
}) {
  let linkedEvidenceIds = params.evidenceIds ?? [];
  if (linkedEvidenceIds.length === 0 && params.proposal.opportunityId) {
    const oppEvidence = await listEvidenceSnapshots({
      opportunityId: params.proposal.opportunityId,
      limit: 10,
    });
    linkedEvidenceIds = oppEvidence.map((e) => e.id);
  }

  return insertAgentReport({
    proposalId: params.proposal.id,
    agentType: "scout",
    modelId: params.modelId ?? "deterministic:scout-v1",
    recommendation: "propose",
    confidence: Math.min(1, Math.max(0, Number((params.proposal.discoveryScore / 100).toFixed(3)))),
    summary: params.proposal.discoveryReason,
    reasoning: {
      coingeckoId: params.proposal.coingeckoId,
      tokenAddress: params.proposal.tokenAddress,
      tokenSymbol: params.proposal.tokenSymbol,
      tokenName: params.proposal.tokenName,
      discoveryScore: params.proposal.discoveryScore,
      signalType: params.signalType ?? "MANUAL_OR_OPPORTUNITY_SUBMISSION",
      proposedAmountUsd: params.proposal.proposedAmountUsd,
      marketSnapshot: params.marketSnapshot ?? {},
    },
    evidenceIds: linkedEvidenceIds,
  });
}

export async function runFullCommitteePipeline(params: {
  committeeId: string;
  policy: TreasuryPolicy;
  treasurySnapshot: TreasurySnapshot;
  coingecko: CoinGeckoClient;
  connection?: Connection;
  proposedAmountUsd?: number;
  maxCandidates?: number;
  forceRefresh?: boolean;
  nowMs?: number;
  customInvoker?: StructuredModelInvoker;
  scoutScope?: "long_tail" | "allowlist";
}): Promise<CommitteeWorkflowOutput> {
  const scan = await runScoutDiscovery({
    committeeId: params.committeeId,
    policy: params.policy,
    coingecko: params.coingecko,
    scope: params.scoutScope,
    maxCandidates: params.maxCandidates ?? 3,
    forceRefresh: params.forceRefresh,
    customInvoker: params.customInvoker,
  });

  if (!scan.ok || scan.opportunities.length === 0) {
    throw new Error(scan.error?.message ?? "Scout discovered zero opportunities from CoinGecko");
  }

  const topOpp = scan.opportunities[0]!;
  const proposal = await createProposalRecord({
    committeeId: params.committeeId,
    policyVersionId: params.policy.id,
    opportunityId: topOpp.id,
    coingeckoId: topOpp.coingeckoId,
    tokenAddress: topOpp.tokenAddress ?? `unavailable:coingecko:${topOpp.coingeckoId}`,
    tokenSymbol: topOpp.tokenSymbol,
    tokenName: topOpp.tokenName,
    proposedAmountUsd: params.proposedAmountUsd ?? topOpp.suggestedAmountUsd,
    discoveryReason: topOpp.discoveryReason,
    discoveryScore: topOpp.discoveryScore,
  });

  const scoutExec = await createAgentExecution({
    committeeId: params.committeeId,
    proposalId: proposal.id,
    threadId: proposal.threadId,
    agentType: "scout",
    stepOrder: 0,
    attempt: 1,
    modelId: scan.modelId,
    inputSummary: { maxCandidates: params.maxCandidates ?? 3 },
  });

  await recordScoutProposalReport({
    proposal,
    modelId: scan.modelId,
    signalType: topOpp.signalType,
    marketSnapshot: topOpp.marketSnapshot as unknown as Record<string, unknown>,
  });

  await completeAgentExecution({
    id: scoutExec.id,
    status: "completed",
    modelId: scan.modelId,
    outputSummary: {
      provider: scan.provider ?? "deterministic",
      latencyMs: scan.latencyMs ?? 0,
      tokenUsage: scan.tokenUsage ?? null,
      opportunityId: topOpp.id,
      coingeckoId: topOpp.coingeckoId,
      discoveryScore: topOpp.discoveryScore,
    },
  });

  const result = await runDeliberationWorkflow({
    proposal,
    policy: params.policy,
    treasurySnapshot: params.treasurySnapshot,
    coingecko: params.coingecko,
    connection: params.connection,
    forceRefresh: params.forceRefresh,
    nowMs: params.nowMs,
    customInvoker: params.customInvoker,
  });

  const scoutTrace: GraphExecutionTraceEntry = {
    node: "scout",
    stepOrder: 0,
    startedAt: scoutExec.startedAt,
    completedAt: new Date().toISOString(),
    nextNode: "analyst",
  };

  return {
    ...result,
    trace: [scoutTrace, ...result.trace],
  };
}
