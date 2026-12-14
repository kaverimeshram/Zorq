import { z } from "zod";
import type { EvidenceSnapshot } from "@/types/domain";

export const CitedClaimSchema = z.object({
  claim: z.string().min(10),
  evidenceSnapshotId: z.string().uuid(),
  value: z.number().nullable(),
  unit: z.string().min(1),
  source: z.string().min(1),
  endpointRef: z.string().min(1),
  observedAt: z.string().datetime({ offset: true }),
  dataStatus: z.enum(["available", "unavailable", "stale"]),
});

export const ScoutCandidateSchema = z.object({
  coingeckoId: z.string().min(1),
  tokenAddress: z.string().min(32).max(44).nullable(),
  tokenSymbol: z.string().min(1).max(20),
  tokenName: z.string().min(1).max(80),
  network: z.literal("devnet"),
  signalType: z.string().min(3).max(60),
  suggestedAmountUsd: z.number().positive(),
  marketMetrics: z.object({
    priceUsd: z.number().nonnegative().nullable(),
    marketCapUsd: z.number().nonnegative().nullable(),
    volume24hUsd: z.number().nonnegative().nullable(),
    priceChange24hPct: z.number().nullable(),
    liquidityUsd: z.number().nonnegative().nullable(),
  }),
  discoveryReason: z.string().min(20).max(600),
  initialOpportunityScore: z.number().min(0).max(100),
  dataSource: z.string().min(1),
  endpointRef: z.string().min(1),
  observedAt: z.string().datetime({ offset: true }),
  dataStatus: z.enum(["available", "unavailable", "stale"]),
});

export const ScoutOutputSchema = z.object({
  candidates: z.array(ScoutCandidateSchema).min(1).max(5),
});

export const AnalystOutputSchema = z.object({
  recommendation: z.enum(["investigate", "approve", "caution", "reject"]),
  confidence: z.number().min(0).max(1),
  thesisSummary: z.string().min(30).max(1200),
  priceAndVolumeAnalysis: z.string().min(20),
  liquidityAssessment: z.string().min(20),
  holderConcentrationStatus: z.enum(["available", "unavailable"]),
  holderConcentrationNotes: z.string().min(10),
  securityInfoStatus: z.enum(["available", "unavailable"]),
  securitySignals: z.array(z.string()),
  unavailableDataFields: z.array(z.string()),
  citedClaims: z.array(CitedClaimSchema).min(2),
});

export const RiskObjectionSchema = z.object({
  title: z.string().min(5),
  severity: z.enum(["low", "medium", "high", "critical"]),
  rationale: z.string().min(20),
  evidenceSnapshotId: z.string().uuid().nullable(),
});

export const RiskOutputSchema = z.object({
  decision: z.enum(["ACCEPT", "REJECT", "REQUEST_MORE_DATA"]),
  riskScore: z.number().min(0).max(100),
  classification: z.enum(["low", "medium", "high", "critical"]),
  recommendation: z.enum(["approve", "caution", "reject", "needs_more_research"]),
  confidence: z.number().min(0).max(1),
  objections: z.array(RiskObjectionSchema).min(1),
  policyViolations: z.array(z.string()),
  reasonsToReject: z.array(z.string()),
  reconsiderationConditions: z.array(z.string()),
  missingOrUnreliableEvidence: z.array(z.string()),
  disagreementWithAnalyst: z.string().min(20),
  citedClaims: z.array(CitedClaimSchema).min(1),
});

export const TreasurerOutputSchema = z.object({
  recommendation: z.enum(["ready_to_execute", "block"]),
  confidence: z.number().min(0).max(1),
  proposedAllocationUsd: z.number().positive(),
  estimatedTradeSizeUsd: z.number().positive(),
  estimatedTokenQuantity: z.number().positive().nullable(),
  marketReferencePriceUsd: z.number().positive().nullable(),
  marketPriceObservedAt: z.string().datetime({ offset: true }).nullable(),
  swapQuoteStatus: z.enum(["available", "unavailable", "stale"]),
  quoteSource: z.string().min(1),
  routeId: z.string().min(1),
  expectedSlippageBps: z.number().int().min(0).nullable(),
  slippageWithinPolicy: z.boolean().nullable(),
  executionAssumptions: z.array(z.string()).min(2),
  checksSummary: z.array(z.string()).min(3),
  blockingReason: z.string().nullable(),
  executionStatusNote: z.literal("PREPARATION_ONLY_NO_M2_EXECUTION"),
});

export type CitedClaim = z.infer<typeof CitedClaimSchema>;
export type ScoutCandidate = z.infer<typeof ScoutCandidateSchema>;
export type ScoutOutput = z.infer<typeof ScoutOutputSchema>;
export type AnalystOutput = z.infer<typeof AnalystOutputSchema>;
export type RiskOutput = z.infer<typeof RiskOutputSchema>;
export type TreasurerOutput = z.infer<typeof TreasurerOutputSchema>;

export interface EvidenceVerificationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Deterministically verifies that every cited claim binds to an actual persisted
 * evidence snapshot and never claims a non-null number when the snapshot is unavailable.
 */
export function verifyCitedClaimsAgainstEvidence(
  claims: CitedClaim[],
  evidenceSnapshots: EvidenceSnapshot[]
): EvidenceVerificationResult {
  const byId = new Map(evidenceSnapshots.map((snap) => [snap.id, snap]));
  const errors: string[] = [];

  for (const claim of claims) {
    const snap = byId.get(claim.evidenceSnapshotId);
    if (!snap) {
      errors.push(`Cited unknown evidenceSnapshotId ${claim.evidenceSnapshotId}`);
      continue;
    }

    if (claim.dataStatus !== snap.dataStatus) {
      errors.push(
        `Claim "${claim.claim}" declared dataStatus=${claim.dataStatus} but snapshot ${snap.id} is ${snap.dataStatus}`
      );
    }

    if (claim.source !== snap.source || claim.endpointRef !== snap.endpointRef) {
      errors.push(
        `Claim "${claim.claim}" source/endpointRef mismatch against snapshot ${snap.id}`
      );
    }

    if (claim.unit !== snap.metricUnit) {
      errors.push(
        `Claim "${claim.claim}" unit (${claim.unit}) differs from snapshot ${snap.id} (${snap.metricUnit})`
      );
    }

    if (Date.parse(claim.observedAt) !== Date.parse(snap.observedAt)) {
      errors.push(
        `Claim "${claim.claim}" observedAt (${claim.observedAt}) differs from snapshot ${snap.id} (${snap.observedAt})`
      );
    }

    if (snap.metricValue === null && claim.value !== null) {
      errors.push(
        `Claim "${claim.claim}" reported value=${claim.value} for null snapshot ${snap.id} (${snap.metricName})`
      );
    }

    if (snap.dataStatus === "available" && snap.metricValue !== null && claim.value === null) {
      errors.push(
        `Claim "${claim.claim}" omitted numeric value for available snapshot ${snap.id} (${snap.metricName})`
      );
    }

    if (
      snap.dataStatus === "available" &&
      snap.metricValue !== null &&
      claim.value !== null &&
      Math.abs(snap.metricValue - claim.value) > Math.max(1e-6, Math.abs(snap.metricValue) * 0.01)
    ) {
      errors.push(
        `Claim value (${claim.value}) diverges from persisted snapshot ${snap.id} value (${snap.metricValue})`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}
