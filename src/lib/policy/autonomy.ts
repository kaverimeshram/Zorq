import type { AutonomyTier, PolicyDecision, TreasuryPolicy } from "@/types/domain";

export interface AutonomyClassification {
  tier: AutonomyTier;
  requiredSigners: number;
  requiresHumanApproval: boolean;
  requiresSecondSigner: boolean;
  executionMode: "restricted_auto" | "squads_multisig";
  decisionIfRulesPass: Exclude<PolicyDecision, "BLOCKED">;
  rationale: string;
}

/**
 * Deterministically classifies a trade amount into Small / Medium / Large autonomy tiers.
 * Never depends on LLM output or client-supplied tier claims.
 */
export function classifyAutonomyTier(
  amountUsd: number,
  policy: TreasuryPolicy
): AutonomyClassification {
  if (amountUsd <= policy.smallAutoLimitUsd) {
    if (policy.autoExecutionEnabled) {
      return {
        tier: "small_auto",
        requiredSigners: 0,
        requiresHumanApproval: false,
        requiresSecondSigner: false,
        executionMode: "restricted_auto",
        decisionIfRulesPass: "ALLOWED",
        rationale: `Amount ($${amountUsd.toFixed(2)}) <= smallAutoLimitUsd ($${policy.smallAutoLimitUsd.toFixed(
          2
        )}) and autoExecutionEnabled=true; eligible for capped restricted Devnet account.`,
      };
    }

    return {
      tier: "small_auto",
      requiredSigners: 1,
      requiresHumanApproval: true,
      requiresSecondSigner: false,
      executionMode: "squads_multisig",
      decisionIfRulesPass: "REQUIRES_HUMAN_APPROVAL",
      rationale: `Amount ($${amountUsd.toFixed(2)}) <= smallAutoLimitUsd ($${policy.smallAutoLimitUsd.toFixed(
        2
      )}), but autoExecutionEnabled=false; requires 1 Human Chair approval.`,
    };
  }

  if (amountUsd <= policy.mediumChairLimitUsd) {
    return {
      tier: "medium_chair",
      requiredSigners: 1,
      requiresHumanApproval: true,
      requiresSecondSigner: false,
      executionMode: "squads_multisig",
      decisionIfRulesPass: "REQUIRES_HUMAN_APPROVAL",
      rationale: `Amount ($${amountUsd.toFixed(2)}) falls in Medium tier (<= $${policy.mediumChairLimitUsd.toFixed(
        2
      )}); requires 1 Human Chair approval and Squads multisig transaction.`,
    };
  }

  return {
    tier: "large_multisig",
    requiredSigners: 2,
    requiresHumanApproval: true,
    requiresSecondSigner: true,
    executionMode: "squads_multisig",
    decisionIfRulesPass: "REQUIRES_SECOND_APPROVAL",
    rationale: `Amount ($${amountUsd.toFixed(2)}) > mediumChairLimitUsd ($${policy.mediumChairLimitUsd.toFixed(
      2
    )}); Large tier requires Human Chair + Second Signer (2-of-N Squads multisig).`,
  };
}
