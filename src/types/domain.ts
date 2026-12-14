export type MemberRole = "chair" | "signer" | "observer";

export type ProposalStatus =
  | "discovered"
  | "researching"
  | "deliberated"
  | "blocked_by_risk"
  | "awaiting_approval"
  | "approved_auto"
  | "approved"
  | "rejected"
  | "tx_prepared"
  | "executing"
  | "executed"
  | "failed";

export type AutonomyTier = "small_auto" | "medium_chair" | "large_multisig";

export type AgentKind = "scout" | "analyst" | "risk" | "treasurer";

export interface ApprovedTokenConfig {
  symbol: string;
  mint: string;
  coingeckoId: string;
}

export interface Committee {
  id: string;
  name: string;
  network: "devnet";
  treasuryAddress: string;
  multisigAddress: string;
  restrictedExecutorAddress: string | null;
  baseStablecoinMint: string;
  createdAt: string;
}

export interface Member {
  id: string;
  committeeId: string;
  walletAddress: string;
  displayName: string;
  role: MemberRole;
  isActive: boolean;
  createdAt: string;
}

export interface TreasuryPolicy {
  id: string;
  committeeId: string;
  version: number;
  maxTradeSizeUsd: number;
  maxTokenExposurePct: number;
  minStablecoinReserveUsd: number;
  maxSlippageBps: number;
  dailySpendingLimitUsd: number;
  smallAutoLimitUsd: number;
  mediumChairLimitUsd: number;
  autoExecutionEnabled: boolean;
  approvedTokens: ApprovedTokenConfig[];
  approvedRoutes: string[];
  createdBy: string;
  changeReason: string;
  isActive: boolean;
  createdAt: string;
}

export interface ProposalSummary {
  id: string;
  tokenSymbol: string;
  tokenName: string;
  tokenAddress: string;
  proposedAmountUsd: number;
  status: ProposalStatus;
  autonomyTier: AutonomyTier | null;
  discoveryScore: number;
  createdAt: string;
}

export interface TransactionSummary {
  id: string;
  proposalId: string;
  executionMode: "restricted_auto" | "squads_multisig";
  routeId: string;
  transactionSignature: string | null;
  amountUsd: number;
  status: "prepared" | "pending_signatures" | "submitted" | "confirmed" | "failed";
  createdAt: string;
}

export interface TokenBalance {
  mint: string;
  symbol: string;
  amount: number;
  decimals: number;
  usdValue: number | null;
  priceStatus: "available" | "unavailable" | "stale";
}

export interface VaultSnapshot {
  label: string;
  address: string | null;
  configured: boolean;
  rpcStatus: "ok" | "unconfigured" | "error";
  errorMessage?: string;
  solBalance: number | null;
  tokens: TokenBalance[];
  totalUsd: number | null;
}

export interface TreasurySnapshot {
  network: "devnet";
  multisigVault: VaultSnapshot;
  restrictedExecutionAccount: VaultSnapshot & { enabled: boolean };
  availableStablecoinBalance: number | null;
  observedAt: string;
}

export interface CommitteeOverview {
  dataSource: "supabase" | "unseeded_db" | "unconfigured_preview";
  committee: Committee;
  members: Member[];
  activePolicy: TreasuryPolicy;
  stats: {
    activeProposals: number;
    pendingApprovals: number;
    executedTodayUsd: number;
  };
  recentProposals: ProposalSummary[];
  recentTransactions: TransactionSummary[];
}

export interface HealthStatus {
  ok: boolean;
  network: "devnet";
  milestone: number;
  db: "ok" | "unconfigured" | "error";
  solanaRpc: "ok" | "error";
  details: {
    rpcEndpoint: string;
    supabaseConfigured: boolean;
  };
  checkedAt: string;
}
