export type MemberRole = "chair" | "signer" | "observer";

export type ProposalStatus =
  | "discovered"
  | "researching"
  | "deliberated"
  | "needs_more_data"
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

export type PolicyDecision =
  | "ALLOWED"
  | "REQUIRES_HUMAN_APPROVAL"
  | "REQUIRES_SECOND_APPROVAL"
  | "BLOCKED";

export type VoteDecision = "approve" | "reject" | "request_research";

export type AgentKind = "scout" | "analyst" | "risk" | "treasurer";

export type AgentStepKind = AgentKind | "policy_gate";

export type DataStatus = "available" | "unavailable" | "stale";

export type RiskDecision = "ACCEPT" | "REJECT" | "REQUEST_MORE_DATA";

export type AgentRecommendation =
  | "propose"
  | "investigate"
  | "approve"
  | "caution"
  | "reject"
  | "needs_more_research"
  | "ready_to_execute"
  | "block";

export type RiskClassification = "low" | "medium" | "high" | "critical";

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
  maxSingleTradePct: number;
  maxTokenExposurePct: number;
  minStablecoinReserveUsd: number;
  minLiquidityUsd: number;
  maxSlippageBps: number;
  maxPriceAgeSeconds: number;
  dailySpendingLimitUsd: number;
  smallAutoLimitUsd: number;
  mediumChairLimitUsd: number;
  autoExecutionEnabled: boolean;
  approvedTokens: ApprovedTokenConfig[];
  approvedRoutes: string[];
  supportedNetworks: string[];
  createdBy: string;
  changeReason: string;
  isActive: boolean;
  createdAt: string;
}

export interface PolicyRuleCheck {
  rule: string;
  passed: boolean;
  actual: string;
  limit: string;
  message: string;
}

export interface PolicyEvaluationResult {
  decision: PolicyDecision;
  allowedToExecuteWithoutHuman: boolean;
  tier: AutonomyTier;
  requiredSigners: number;
  policyVersion: number;
  violations: string[];
  rules: PolicyRuleCheck[];
  evaluatedAt: string;
}

export interface OpportunityMarketSnapshot {
  priceUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  liquidityUsd: number | null;
}

export interface Opportunity {
  id: string;
  committeeId: string;
  coingeckoId: string;
  tokenAddress: string | null;
  tokenSymbol: string;
  tokenName: string;
  network: "devnet";
  signalType: string;
  discoveryScore: number;
  discoveryReason: string;
  suggestedAmountUsd: number;
  marketSnapshot: OpportunityMarketSnapshot;
  dataStatus: DataStatus;
  source: string;
  endpointRef: string;
  observedAt: string;
  createdAt: string;
}

export interface ProposalSummary {
  id: string;
  committeeId?: string;
  opportunityId?: string | null;
  coingeckoId?: string | null;
  tokenSymbol: string;
  tokenName: string;
  tokenAddress: string;
  proposedAmountUsd: number;
  status: ProposalStatus;
  autonomyTier: AutonomyTier | null;
  discoveryScore: number;
  discoveryReason?: string;
  blockedReason?: string | null;
  threadId?: string;
  createdAt: string;
  updatedAt?: string;
  latestAnalystRecommendation?: AgentRecommendation | null;
  riskClassification?: RiskClassification | null;
  riskRecommendation?: RiskDecision | null;
  disagreementSummary?: string | null;
}

export interface ProposalRecord extends ProposalSummary {
  committeeId: string;
  policyVersionId: string;
  opportunityId: string | null;
  coingeckoId: string | null;
  discoveryReason: string;
  threadId: string;
  createdByAgent: string;
  blockedReason: string | null;
  updatedAt: string;
}

export interface EvidenceSnapshot {
  id: string;
  proposalId: string | null;
  opportunityId: string | null;
  agentType: AgentKind;
  metricName: string;
  metricValue: number | null;
  metricUnit: string;
  dataStatus: DataStatus;
  source: string;
  endpointRef: string;
  rawPayload: Record<string, unknown>;
  observedAt: string;
  createdAt: string;
}

export interface AgentReport {
  id: string;
  proposalId: string;
  agentType: AgentKind;
  modelId: string;
  recommendation: AgentRecommendation;
  confidence: number;
  summary: string;
  reasoning: Record<string, unknown>;
  evidenceIds: string[];
  createdAt: string;
}

export interface RiskObjection {
  title: string;
  severity: RiskClassification;
  rationale: string;
  evidenceSnapshotId: string | null;
}

export interface RiskAssessment {
  id: string;
  proposalId: string;
  agentReportId: string;
  riskScore: number;
  classification: RiskClassification;
  decision: RiskDecision;
  objections: RiskObjection[];
  policyViolations: string[];
  reasonsToReject: string[];
  reconsiderationConditions: string[];
  isBlocking: boolean;
  createdAt: string;
}

export interface TreasurerProposalRecord {
  id: string;
  proposalId: string;
  committeeId: string;
  agentReportId: string;
  proposedAllocationUsd: number;
  estimatedTradeSizeUsd: number;
  estimatedTokenQuantity: number | null;
  marketPriceUsd: number | null;
  marketPriceObservedAt: string | null;
  swapQuoteStatus: DataStatus;
  quoteSource: string;
  routeId: string;
  estimatedSlippageBps: number | null;
  executionAssumptions: string[];
  validationChecks: string[];
  isBlocked: boolean;
  blockingReason: string | null;
  createdAt: string;
}

export interface AgentExecutionRecord {
  id: string;
  committeeId: string;
  proposalId: string;
  threadId: string;
  agentType: AgentStepKind;
  stepOrder: number;
  attempt: number;
  status: "running" | "completed" | "failed" | "skipped" | "interrupted";
  modelId: string;
  inputSummary: Record<string, unknown>;
  outputSummary: Record<string, unknown> | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface ProposalStatusChange {
  id: string;
  proposalId: string;
  fromStatus: ProposalStatus | null;
  toStatus: ProposalStatus;
  changedBy: string;
  reason: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ApprovalRequestRecord {
  id: string;
  committeeId: string;
  proposalId: string;
  policyVersionId: string;
  autonomyTier: AutonomyTier;
  requiredSigners: number;
  collectedSigners: number;
  requestedAmountUsd: number;
  status: "pending" | "approved" | "rejected" | "superseded";
  policyDecision: PolicyDecision;
  policyReasons: string[];
  createdAt: string;
  resolvedAt: string | null;
}

export interface VoteRecord {
  id: string;
  proposalId: string;
  memberId: string;
  walletAddress?: string;
  memberRole?: MemberRole;
  displayName?: string;
  decision: VoteDecision;
  approvedAmountUsd: number | null;
  comment: string;
  walletSignature: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  committeeId: string;
  proposalId: string | null;
  sequenceNo: number;
  eventType: string;
  actor: string;
  eventData: Record<string, unknown>;
  prevHash: string;
  eventHash: string;
  createdAt: string;
}

export interface TransactionSummary {
  id: string;
  proposalId: string;
  committeeId?: string;
  executionMode: "restricted_auto" | "squads_multisig";
  routeId: string;
  squadsTransactionIndex?: number | null;
  squadsProposalPda?: string | null;
  squadsTxStatus?: string | null;
  transactionSignature: string | null;
  inputMint?: string;
  outputMint?: string;
  amountUsd: number;
  inputAmountRaw?: string;
  expectedOutputRaw?: string;
  quotePriceUsd?: number;
  marketRefPriceUsd?: number;
  expectedSlippageBps?: number;
  quoteFetchedAt?: string;
  idempotencyKey?: string;
  status: "prepared" | "pending_signatures" | "submitted" | "confirmed" | "failed";
  simulationStatus?: "not_simulated" | "passed" | "failed";
  simulationLogs?: string[];
  simulationUnitsConsumed?: number | null;
  simulationError?: string | null;
  simulatedAt?: string | null;
  explorerUrl?: string | null;
  quoteHash?: string | null;
  preparedTxBase64?: string | null;
  preparedMessageSha256?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  confirmedAt?: string | null;
}

export interface SquadsMultisigStatus {
  configured: boolean;
  existsOnDevnet: boolean;
  multisigAddress: string | null;
  vaultPda: string | null;
  threshold: number | null;
  transactionIndex: number | null;
  staleTransactionIndex: number | null;
  membersCount: number | null;
  status: "ok" | "unconfigured" | "unavailable";
  note: string;
}

export interface CommitteeProposalBundle {
  proposal: ProposalRecord;
  policyVersion: TreasuryPolicy;
  evidenceSnapshots: EvidenceSnapshot[];
  agentReports: AgentReport[];
  riskAssessment: RiskAssessment | null;
  treasurerProposal: TreasurerProposalRecord | null;
  agentExecutions: AgentExecutionRecord[];
  statusChanges: ProposalStatusChange[];
  approvalRequest: ApprovalRequestRecord | null;
  votes: VoteRecord[];
  auditEvents: AuditEvent[];
  transactions: TransactionSummary[];
}

export interface TokenBalance {
  mint: string;
  symbol: string;
  amount: number;
  decimals: number;
  usdValue: number | null;
  priceStatus: DataStatus;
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
  devnetGenesisVerified?: boolean;
  coingecko?: "ok" | "error";
  details: {
    rpcEndpoint: string;
    supabaseConfigured: boolean;
    integrations?: Record<string, unknown>;
  };
  checkedAt: string;
}
