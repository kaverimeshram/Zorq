import { PublicKey } from "@solana/web3.js";
import { z } from "zod";

export const COINGECKO_ID_REGEX = /^[a-z0-9][a-z0-9-]*$/i;

export const coingeckoIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(COINGECKO_ID_REGEX, "Invalid CoinGecko ID format (alphanumeric and hyphens only)");

export const solanaPubkeySchema = z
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
  scope: z.enum(["long_tail", "allowlist"]).default("long_tail"),
});

export const CreateProposalBodySchema = z.object({
  opportunityId: z.string().uuid().optional(),
  coingeckoId: coingeckoIdSchema,
  tokenAddress: solanaPubkeySchema.optional(),
  tokenSymbol: z.string().trim().min(1).max(20),
  tokenName: z.string().trim().min(1).max(80),
  proposedAmountUsd: z.number().min(0.01).max(1_000_000),
  discoveryReason: z.string().trim().min(10).max(600),
  discoveryScore: z.number().min(0).max(100).default(50),
});

export const DeliberateProposalBodySchema = z.object({
  proposedAmountUsd: z.number().min(0.01).max(1_000_000).optional(),
  forceRefresh: z.boolean().default(false),
});

export const RunCommitteeWorkflowBodySchema = z.object({
  proposalId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  coingeckoId: coingeckoIdSchema.optional(),
  tokenAddress: solanaPubkeySchema.optional(),
  tokenSymbol: z.string().trim().min(1).max(20).optional(),
  tokenName: z.string().trim().min(1).max(80).optional(),
  proposedAmountUsd: z.number().min(0.01).max(1_000_000).optional(),
  discoveryReason: z.string().trim().min(10).max(600).optional(),
  maxCandidates: z.number().int().min(1).max(5).default(3),
  forceRefresh: z.boolean().default(false),
});

export const UpdateCommitteeBodySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  treasuryAddress: solanaPubkeySchema.optional(),
  multisigAddress: solanaPubkeySchema.optional(),
  restrictedExecutorAddress: solanaPubkeySchema.nullable().optional(),
});

export const UpsertMemberBodySchema = z.object({
  walletAddress: solanaPubkeySchema,
  displayName: z.string().trim().min(2).max(80),
  role: z.enum(["chair", "signer", "observer"]),
  isActive: z.boolean().default(true),
});

export const ApprovedTokenInputSchema = z.object({
  symbol: z.string().trim().min(1).max(20),
  mint: solanaPubkeySchema,
  coingeckoId: coingeckoIdSchema,
});

export const UpdatePolicyBodySchema = z
  .object({
    maxTradeSizeUsd: z.number().min(0.01).max(1_000_000),
    maxSingleTradePct: z.number().positive().max(100).default(20),
    maxTokenExposurePct: z.number().positive().max(100),
    minStablecoinReserveUsd: z.number().min(0).max(10_000_000),
    minLiquidityUsd: z.number().min(0).max(100_000_000).default(0),
    maxSlippageBps: z.number().int().min(1).max(2_000),
    maxPriceAgeSeconds: z.number().int().min(10).max(3_600).default(120),
    dailySpendingLimitUsd: z.number().min(0.01).max(10_000_000),
    smallAutoLimitUsd: z.number().min(0).max(1_000_000),
    mediumChairLimitUsd: z.number().min(0.01).max(1_000_000),
    autoExecutionEnabled: z.boolean(),
    approvedTokens: z.array(ApprovedTokenInputSchema).min(1).max(50),
    approvedRoutes: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
    changeReason: z.string().trim().min(5).max(500),
  })
  .refine((d) => d.smallAutoLimitUsd <= d.mediumChairLimitUsd, {
    message: "smallAutoLimitUsd must be <= mediumChairLimitUsd",
  })
  .refine((d) => d.maxTradeSizeUsd <= d.dailySpendingLimitUsd, {
    message: "maxTradeSizeUsd cannot exceed dailySpendingLimitUsd",
  });

export const EvaluatePolicyBodySchema = z.object({
  proposalId: z.string().uuid().optional(),
  amountUsd: z.number().min(0.01).max(1_000_000).optional(),
  tokenAddress: solanaPubkeySchema.optional(),
  coingeckoId: coingeckoIdSchema.optional(),
  routeId: z.string().trim().min(1).max(60).optional(),
  network: z.string().trim().min(1).max(20).default("devnet"),
});

export const ProposalVoteBodySchema = z.object({
  decision: z.enum(["approve", "reject", "request_research"]),
  comment: z.string().trim().min(1).max(500).default("Committee governance decision"),
});

export const ProposalRejectBodySchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const PrepareTransactionBodySchema = z.object({
  routeId: z.string().trim().min(1).max(60).optional(),
  network: z.string().trim().min(1).max(20).default("devnet"),
  feePayer: solanaPubkeySchema.optional(),
});

export const SimulateTransactionBodySchema = z.object({
  transactionId: z.string().uuid(),
  serializedTxBase64: z.string().min(16).optional(),
});

export const ExecuteTransactionBodySchema = z.object({
  transactionId: z.string().uuid(),
  signedTxBase64: z.string().min(16).optional(),
  network: z.string().trim().min(1).max(20).default("devnet"),
});
