import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";

export const COINGECKO_ID_REGEX = /^[a-z0-9][a-z0-9-]*$/i;

export const coingeckoIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(COINGECKO_ID_REGEX, "Invalid CoinGecko ID format (alphanumeric and hyphens only)");

const optionalSolanaPubkeySchema = z
  .string()
  .trim()
  .min(32)
  .max(44)
  .refine(
    (val) => {
      try {
        new PublicKey(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: "Invalid Solana base58 public key" }
  );

export const ScanOpportunitiesBodySchema = z.object({
  maxCandidates: z.number().int().min(1).max(5).default(3),
  promoteTopCandidate: z.boolean().default(false),
});

export const CreateProposalBodySchema = z.object({
  opportunityId: z.string().uuid().optional(),
  coingeckoId: coingeckoIdSchema,
  tokenAddress: optionalSolanaPubkeySchema.optional(),
  tokenSymbol: z.string().trim().min(1).max(20),
  tokenName: z.string().trim().min(1).max(80),
  proposedAmountUsd: z.number().positive().max(1_000_000),
  discoveryReason: z.string().trim().min(10).max(600),
  discoveryScore: z.number().min(0).max(100).default(50),
});

export const DeliberateProposalBodySchema = z.object({
  proposedAmountUsd: z.number().positive().max(1_000_000).optional(),
  forceRefresh: z.boolean().default(false),
});

export const RunCommitteeWorkflowBodySchema = z.object({
  proposalId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  coingeckoId: coingeckoIdSchema.optional(),
  tokenAddress: optionalSolanaPubkeySchema.optional(),
  tokenSymbol: z.string().trim().min(1).max(20).optional(),
  tokenName: z.string().trim().min(1).max(80).optional(),
  proposedAmountUsd: z.number().positive().max(1_000_000).optional(),
  discoveryReason: z.string().trim().min(10).max(600).optional(),
  maxCandidates: z.number().int().min(1).max(5).default(3),
  forceRefresh: z.boolean().default(false),
});

export type ApiErrorCode =
  | "ERR_VALIDATION"
  | "ERR_UNAUTHORIZED"
  | "ERR_FORBIDDEN_ROLE"
  | "ERR_POLICY_VIOLATION"
  | "ERR_RISK_BLOCKED"
  | "ERR_NOT_FOUND"
  | "ERR_INVALID_STATE"
  | "ERR_STALE_MARKET_DATA"
  | "ERR_UPSTREAM_DATA"
  | "ERR_WORKFLOW_FAILED";

export function apiErrorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: Record<string, unknown>
) {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    },
    { status }
  );
}
