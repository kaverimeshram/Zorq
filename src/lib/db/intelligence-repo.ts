import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { listVotesForProposal } from "@/lib/db/governance-repo";
import { getPreviewStore } from "@/lib/db/preview-store";
import { getSupabaseServerClient } from "@/lib/db/supabase";
import type {
  AgentExecutionRecord,
  AgentKind,
  AgentRecommendation,
  AgentReport,
  AgentStepKind,
  AutonomyTier,
  CommitteeProposalBundle,
  DataStatus,
  EvidenceSnapshot,
  Opportunity,
  OpportunityMarketSnapshot,
  ProposalRecord,
  ProposalStatus,
  ProposalStatusChange,
  ProposalSummary,
  RiskAssessment,
  RiskClassification,
  RiskDecision,
  RiskObjection,
  TransactionSummary,
  TreasurerProposalRecord,
  TreasuryPolicy,
} from "@/types/domain";

export interface InsertOpportunityInput {
  committeeId: string;
  coingeckoId: string;
  tokenAddress: string | null;
  tokenSymbol: string;
  tokenName: string;
  signalType: string;
  discoveryScore: number;
  discoveryReason: string;
  suggestedAmountUsd: number;
  marketSnapshot: OpportunityMarketSnapshot;
  dataStatus: DataStatus;
  source: string;
  endpointRef: string;
  observedAt: string;
}

export interface CreateProposalInput {
  committeeId: string;
  policyVersionId: string;
  opportunityId?: string | null;
  coingeckoId: string | null;
  tokenAddress: string;
  tokenSymbol: string;
  tokenName: string;
  proposedAmountUsd: number;
  discoveryReason: string;
  discoveryScore: number;
  threadId?: string;
  createdByAgent?: string;
}

export interface InsertEvidenceInput {
  proposalId?: string | null;
  opportunityId?: string | null;
  agentType: AgentKind;
  metricName: string;
  metricValue: number | null;
  metricUnit: string;
  dataStatus: DataStatus;
  source: string;
  endpointRef: string;
  rawPayload?: Record<string, unknown>;
  observedAt: string;
}

export interface InsertAgentReportInput {
  proposalId: string;
  agentType: AgentKind;
  modelId: string;
  recommendation: AgentRecommendation;
  confidence: number;
  summary: string;
  reasoning: Record<string, unknown>;
  evidenceIds: string[];
}

export interface UpsertRiskAssessmentInput {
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
}

export interface UpsertTreasurerProposalInput {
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
}

export interface CreateAgentExecutionInput {
  committeeId: string;
  proposalId: string;
  threadId: string;
  agentType: AgentStepKind;
  stepOrder: number;
  attempt: number;
  modelId: string;
  inputSummary: Record<string, unknown>;
}

interface OpportunityRow {
  id: string;
  committee_id: string;
  coingecko_id: string;
  token_address: string | null;
  token_symbol: string;
  token_name: string;
  network: "devnet";
  signal_type: string;
  discovery_score: number | string;
  discovery_reason: string;
  suggested_amount_usd: number | string;
  market_snapshot: OpportunityMarketSnapshot;
  data_status: DataStatus;
  source: string;
  endpoint_ref: string;
  observed_at: string;
  created_at: string;
}

interface ProposalRow {
  id: string;
  committee_id: string;
  policy_version_id: string;
  opportunity_id: string | null;
  coingecko_id: string | null;
  token_address: string;
  token_symbol: string;
  token_name: string;
  network: "devnet";
  proposed_amount_usd: number | string;
  autonomy_tier: AutonomyTier | null;
  status: ProposalStatus;
  discovery_reason: string;
  discovery_score: number | string;
  thread_id: string;
  created_by_agent: string;
  blocked_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface EvidenceRow {
  id: string;
  proposal_id: string | null;
  opportunity_id: string | null;
  agent_type: AgentKind;
  metric_name: string;
  metric_value: number | string | null;
  metric_unit: string;
  data_status: DataStatus;
  source: string;
  endpoint_ref: string;
  raw_payload: Record<string, unknown>;
  observed_at: string;
  created_at: string;
}

interface AgentReportRow {
  id: string;
  proposal_id: string;
  agent_type: AgentKind;
  model_id: string;
  recommendation: AgentRecommendation;
  confidence: number | string;
  summary: string;
  reasoning: Record<string, unknown>;
  evidence_ids: string[];
  created_at: string;
}

interface RiskAssessmentRow {
  id: string;
  proposal_id: string;
  agent_report_id: string;
  risk_score: number | string;
  classification: RiskClassification;
  decision?: RiskDecision;
  objections: RiskObjection[];
  policy_violations: string[];
  reasons_to_reject: string[];
  reconsideration_conditions: string[];
  is_blocking: boolean;
  created_at: string;
}

interface TreasurerProposalRow {
  id: string;
  proposal_id: string;
  committee_id: string;
  agent_report_id: string;
  proposed_allocation_usd: number | string;
  estimated_trade_size_usd: number | string;
  estimated_token_quantity: number | string | null;
  market_price_usd: number | string | null;
  market_price_observed_at: string | null;
  swap_quote_status: DataStatus;
  quote_source: string;
  route_id: string;
  estimated_slippage_bps: number | null;
  execution_assumptions: string[];
  validation_checks: string[];
  is_blocked: boolean;
  blocking_reason: string | null;
  created_at: string;
}

interface AgentExecutionRow {
  id: string;
  committee_id: string;
  proposal_id: string;
  thread_id: string;
  agent_type: AgentStepKind;
  step_order: number;
  attempt: number;
  status: AgentExecutionRecord["status"];
  model_id: string;
  input_summary: Record<string, unknown>;
  output_summary: Record<string, unknown> | null;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

interface StatusChangeRow {
  id: string;
  proposal_id: string;
  from_status: ProposalStatus | null;
  to_status: ProposalStatus;
  changed_by: string;
  reason: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

interface AuditRow {
  id: string;
  committee_id: string;
  proposal_id: string | null;
  sequence_no: number;
  event_type: string;
  actor: string;
  event_data: Record<string, unknown>;
  prev_hash: string;
  event_hash: string;
  created_at: string;
}

interface TransactionRow {
  id: string;
  proposal_id: string;
  committee_id: string;
  execution_mode: TransactionSummary["executionMode"];
  route_id: string;
  squads_transaction_index: number | null;
  squads_proposal_pda: string | null;
  squads_tx_status: string | null;
  transaction_signature: string | null;
  input_mint: string;
  output_mint: string;
  amount_usd: number | string;
  input_amount_raw: string;
  expected_output_raw: string;
  quote_price_usd: number | string;
  market_ref_price_usd: number | string;
  expected_slippage_bps: number;
  quote_fetched_at: string;
  idempotency_key: string;
  status: TransactionSummary["status"];
  simulation_status: "not_simulated" | "passed" | "failed" | null;
  simulation_logs: string[] | null;
  simulation_units_consumed: number | null;
  simulation_error: string | null;
  simulated_at: string | null;
  explorer_url: string | null;
  quote_hash: string | null;
  prepared_tx_base64: string | null;
  prepared_message_sha256: string | null;
  error_message: string | null;
  created_at: string;
  confirmed_at: string | null;
}

interface PolicyRow {
  id: string;
  committee_id: string;
  version: number;
  max_trade_size_usd: number | string;
  max_single_trade_pct: number | string | null;
  max_token_exposure_pct: number | string;
  min_stablecoin_reserve_usd: number | string;
  min_liquidity_usd: number | string | null;
  max_slippage_bps: number;
  max_price_age_seconds: number | null;
  daily_spending_limit_usd: number | string;
  small_auto_limit_usd: number | string;
  medium_chair_limit_usd: number | string;
  auto_execution_enabled: boolean;
  approved_tokens: TreasuryPolicy["approvedTokens"];
  approved_routes: string[];
  supported_networks: string[] | null;
  created_by: string;
  change_reason: string;
  is_active: boolean;
  created_at: string;
}

function mapOpportunityRow(row: OpportunityRow): Opportunity {
  return {
    id: row.id,
    committeeId: row.committee_id,
    coingeckoId: row.coingecko_id,
    tokenAddress: row.token_address,
    tokenSymbol: row.token_symbol,
    tokenName: row.token_name,
    network: row.network,
    signalType: row.signal_type,
    discoveryScore: Number(row.discovery_score),
    discoveryReason: row.discovery_reason,
    suggestedAmountUsd: Number(row.suggested_amount_usd),
    marketSnapshot: row.market_snapshot,
    dataStatus: row.data_status,
    source: row.source,
    endpointRef: row.endpoint_ref,
    observedAt: row.observed_at,
    createdAt: row.created_at,
  };
}

function mapProposalRow(row: ProposalRow): ProposalRecord {
  return {
    id: row.id,
    committeeId: row.committee_id,
    policyVersionId: row.policy_version_id,
    opportunityId: row.opportunity_id,
    coingeckoId: row.coingecko_id,
    tokenAddress: row.token_address,
    tokenSymbol: row.token_symbol,
    tokenName: row.token_name,
    proposedAmountUsd: Number(row.proposed_amount_usd),
    autonomyTier: row.autonomy_tier,
    status: row.status,
    discoveryReason: row.discovery_reason,
    discoveryScore: Number(row.discovery_score),
    threadId: row.thread_id,
    createdByAgent: row.created_by_agent,
    blockedReason: row.blocked_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEvidenceRow(row: EvidenceRow): EvidenceSnapshot {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    opportunityId: row.opportunity_id,
    agentType: row.agent_type,
    metricName: row.metric_name,
    metricValue: row.metric_value === null ? null : Number(row.metric_value),
    metricUnit: row.metric_unit,
    dataStatus: row.data_status,
    source: row.source,
    endpointRef: row.endpoint_ref,
    rawPayload: row.raw_payload ?? {},
    observedAt: row.observed_at,
    createdAt: row.created_at,
  };
}

function mapAgentReportRow(row: AgentReportRow): AgentReport {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    agentType: row.agent_type,
    modelId: row.model_id,
    recommendation: row.recommendation,
    confidence: Number(row.confidence),
    summary: row.summary,
    reasoning: row.reasoning ?? {},
    evidenceIds: row.evidence_ids ?? [],
    createdAt: row.created_at,
  };
}

function mapRiskRow(row: RiskAssessmentRow): RiskAssessment {
  const decision: RiskDecision =
    row.decision ?? (row.is_blocking ? "REJECT" : row.reconsideration_conditions.length > 0 ? "REQUEST_MORE_DATA" : "ACCEPT");
  return {
    id: row.id,
    proposalId: row.proposal_id,
    agentReportId: row.agent_report_id,
    riskScore: Number(row.risk_score),
    classification: row.classification,
    decision,
    objections: row.objections ?? [],
    policyViolations: row.policy_violations ?? [],
    reasonsToReject: row.reasons_to_reject ?? [],
    reconsiderationConditions: row.reconsideration_conditions ?? [],
    isBlocking: row.is_blocking,
    createdAt: row.created_at,
  };
}

function mapTreasurerRow(row: TreasurerProposalRow): TreasurerProposalRecord {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    committeeId: row.committee_id,
    agentReportId: row.agent_report_id,
    proposedAllocationUsd: Number(row.proposed_allocation_usd),
    estimatedTradeSizeUsd: Number(row.estimated_trade_size_usd),
    estimatedTokenQuantity: row.estimated_token_quantity === null ? null : Number(row.estimated_token_quantity),
    marketPriceUsd: row.market_price_usd === null ? null : Number(row.market_price_usd),
    marketPriceObservedAt: row.market_price_observed_at,
    swapQuoteStatus: row.swap_quote_status,
    quoteSource: row.quote_source,
    routeId: row.route_id,
    estimatedSlippageBps: row.estimated_slippage_bps,
    executionAssumptions: row.execution_assumptions ?? [],
    validationChecks: row.validation_checks ?? [],
    isBlocked: row.is_blocked,
    blockingReason: row.blocking_reason,
    createdAt: row.created_at,
  };
}

function mapExecutionRow(row: AgentExecutionRow): AgentExecutionRecord {
  return {
    id: row.id,
    committeeId: row.committee_id,
    proposalId: row.proposal_id,
    threadId: row.thread_id,
    agentType: row.agent_type,
    stepOrder: row.step_order,
    attempt: row.attempt,
    status: row.status,
    modelId: row.model_id,
    inputSummary: row.input_summary ?? {},
    outputSummary: row.output_summary,
    errorMessage: row.error_message,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function mapStatusChangeRow(row: StatusChangeRow): ProposalStatusChange {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    changedBy: row.changed_by,
    reason: row.reason,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

export async function insertOpportunities(inputs: InsertOpportunityInput[]): Promise<Opportunity[]> {
  if (inputs.length === 0) return [];
  const { configured, client } = getSupabaseServerClient();

  if (!configured || !client) {
    const store = getPreviewStore();
    const now = new Date().toISOString();
    const created: Opportunity[] = inputs.map((item) => ({
      id: randomUUID(),
      committeeId: item.committeeId,
      coingeckoId: item.coingeckoId,
      tokenAddress: item.tokenAddress,
      tokenSymbol: item.tokenSymbol,
      tokenName: item.tokenName,
      network: "devnet",
      signalType: item.signalType,
      discoveryScore: item.discoveryScore,
      discoveryReason: item.discoveryReason,
      suggestedAmountUsd: item.suggestedAmountUsd,
      marketSnapshot: item.marketSnapshot,
      dataStatus: item.dataStatus,
      source: item.source,
      endpointRef: item.endpointRef,
      observedAt: item.observedAt,
      createdAt: now,
    }));
    store.opportunities.unshift(...created);
    return created;
  }

  const rows = inputs.map((item) => ({
    committee_id: item.committeeId,
    coingecko_id: item.coingeckoId,
    token_address: item.tokenAddress,
    token_symbol: item.tokenSymbol,
    token_name: item.tokenName,
    network: "devnet",
    signal_type: item.signalType,
    discovery_score: item.discoveryScore,
    discovery_reason: item.discoveryReason,
    suggested_amount_usd: item.suggestedAmountUsd,
    market_snapshot: item.marketSnapshot,
    data_status: item.dataStatus,
    source: item.source,
    endpoint_ref: item.endpointRef,
    observed_at: item.observedAt,
  }));

  const { data, error } = await client
    .from("opportunities")
    .insert(rows)
    .select("*")
    .returns<OpportunityRow[]>();

  if (error) {
    throw new Error(`Failed to persist opportunities: ${error.message}`);
  }
  return (data ?? []).map(mapOpportunityRow);
}

export async function listOpportunities(committeeId: string, limit = 25): Promise<Opportunity[]> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    return store.opportunities.filter((o) => o.committeeId === committeeId).slice(0, limit);
  }

  const { data, error } = await client
    .from("opportunities")
    .select("*")
    .eq("committee_id", committeeId)
    .order("created_at", { ascending: false })
    .limit(limit)
    .returns<OpportunityRow[]>();

  if (error) {
    throw new Error(`Failed to list opportunities: ${error.message}`);
  }
  return (data ?? []).map(mapOpportunityRow);
}

export async function getOpportunityById(id: string): Promise<Opportunity | null> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    return getPreviewStore().opportunities.find((o) => o.id === id) ?? null;
  }

  const { data, error } = await client
    .from("opportunities")
    .select("*")
    .eq("id", id)
    .maybeSingle<OpportunityRow>();

  if (error) {
    throw new Error(`Failed to fetch opportunity: ${error.message}`);
  }
  return data ? mapOpportunityRow(data) : null;
}

export async function createProposalRecord(input: CreateProposalInput): Promise<ProposalRecord> {
  const threadId = input.threadId ?? `thread-${randomUUID()}`;
  const createdByAgent = input.createdByAgent ?? "scout";
  const { configured, client } = getSupabaseServerClient();

  let record: ProposalRecord;

  if (!configured || !client) {
    const store = getPreviewStore();
    const now = new Date().toISOString();
    record = {
      id: randomUUID(),
      committeeId: input.committeeId,
      policyVersionId: input.policyVersionId,
      opportunityId: input.opportunityId ?? null,
      coingeckoId: input.coingeckoId,
      tokenAddress: input.tokenAddress,
      tokenSymbol: input.tokenSymbol,
      tokenName: input.tokenName,
      proposedAmountUsd: input.proposedAmountUsd,
      autonomyTier: null,
      status: "discovered",
      discoveryReason: input.discoveryReason,
      discoveryScore: input.discoveryScore,
      threadId,
      createdByAgent,
      blockedReason: null,
      createdAt: now,
      updatedAt: now,
    };
    store.proposals.unshift(record);
    store.proposalStatusChanges.push({
      id: randomUUID(),
      proposalId: record.id,
      fromStatus: null,
      toStatus: "discovered",
      changedBy: createdByAgent,
      reason: "Proposal initialized from discovered opportunity",
      metadata: { coingeckoId: input.coingeckoId },
      createdAt: now,
    });
  } else {
    const { data, error } = await client
      .from("proposals")
      .insert({
        committee_id: input.committeeId,
        policy_version_id: input.policyVersionId,
        opportunity_id: input.opportunityId ?? null,
        coingecko_id: input.coingeckoId,
        token_address: input.tokenAddress,
        token_symbol: input.tokenSymbol,
        token_name: input.tokenName,
        network: "devnet",
        proposed_amount_usd: input.proposedAmountUsd,
        status: "discovered",
        discovery_reason: input.discoveryReason,
        discovery_score: input.discoveryScore,
        thread_id: threadId,
        created_by_agent: createdByAgent,
      })
      .select("*")
      .single<ProposalRow>();

    if (error || !data) {
      throw new Error(`Failed to create proposal: ${error?.message ?? "unknown error"}`);
    }
    record = mapProposalRow(data);

    const { error: statusErr } = await client.from("proposal_status_changes").insert({
      proposal_id: record.id,
      from_status: null,
      to_status: "discovered",
      changed_by: createdByAgent,
      reason: "Proposal initialized from discovered opportunity",
      metadata: { coingeckoId: input.coingeckoId },
    });
    if (statusErr) {
      throw new Error(`Failed to record initial proposal status change: ${statusErr.message}`);
    }
  }

  await appendAuditEvent({
    committeeId: record.committeeId,
    proposalId: record.id,
    eventType: "PROPOSAL_CREATED",
    actor: createdByAgent,
    eventData: {
      coingeckoId: record.coingeckoId,
      tokenSymbol: record.tokenSymbol,
      proposedAmountUsd: record.proposedAmountUsd,
      discoveryScore: record.discoveryScore,
    },
  });

  return record;
}

export async function updateProposalStatus(params: {
  proposalId: string;
  toStatus: ProposalStatus;
  changedBy: string;
  reason: string;
  autonomyTier?: AutonomyTier | null;
  blockedReason?: string | null;
  proposedAmountUsd?: number;
  metadata?: Record<string, unknown>;
}): Promise<ProposalRecord> {
  const { configured, client } = getSupabaseServerClient();
  let updated: ProposalRecord;
  let fromStatus: ProposalStatus;

  if (!configured || !client) {
    const store = getPreviewStore();
    const existing = store.proposals.find((p) => p.id === params.proposalId);
    if (!existing) {
      throw new Error(`Proposal ${params.proposalId} not found`);
    }
    fromStatus = existing.status;
    existing.status = params.toStatus;
    if (params.autonomyTier !== undefined) existing.autonomyTier = params.autonomyTier;
    if (params.blockedReason !== undefined) existing.blockedReason = params.blockedReason;
    if (params.proposedAmountUsd !== undefined) existing.proposedAmountUsd = params.proposedAmountUsd;
    existing.updatedAt = new Date().toISOString();
    updated = existing;

    store.proposalStatusChanges.push({
      id: randomUUID(),
      proposalId: params.proposalId,
      fromStatus,
      toStatus: params.toStatus,
      changedBy: params.changedBy,
      reason: params.reason,
      metadata: params.metadata ?? {},
      createdAt: existing.updatedAt,
    });
  } else {
    const { data: currentRow, error: currentErr } = await client
      .from("proposals")
      .select("status")
      .eq("id", params.proposalId)
      .single<{ status: ProposalStatus }>();

    if (currentErr || !currentRow) {
      throw new Error(`Proposal ${params.proposalId} not found`);
    }
    fromStatus = currentRow.status;

    const patch: Record<string, unknown> = {
      status: params.toStatus,
      updated_at: new Date().toISOString(),
    };
    if (params.autonomyTier !== undefined) patch.autonomy_tier = params.autonomyTier;
    if (params.blockedReason !== undefined) patch.blocked_reason = params.blockedReason;
    if (params.proposedAmountUsd !== undefined) patch.proposed_amount_usd = params.proposedAmountUsd;

    const { data: updatedRow, error: updErr } = await client
      .from("proposals")
      .update(patch)
      .eq("id", params.proposalId)
      .select("*")
      .single<ProposalRow>();

    if (updErr || !updatedRow) {
      throw new Error(`Failed to update proposal status: ${updErr?.message ?? "unknown error"}`);
    }
    updated = mapProposalRow(updatedRow);

    const { error: chgErr } = await client.from("proposal_status_changes").insert({
      proposal_id: params.proposalId,
      from_status: fromStatus,
      to_status: params.toStatus,
      changed_by: params.changedBy,
      reason: params.reason,
      metadata: params.metadata ?? {},
    });
    if (chgErr) {
      throw new Error(`Failed to record proposal status transition: ${chgErr.message}`);
    }
  }

  await appendAuditEvent({
    committeeId: updated.committeeId,
    proposalId: updated.id,
    eventType: "PROPOSAL_STATUS_CHANGED",
    actor: params.changedBy,
    eventData: {
      fromStatus,
      toStatus: params.toStatus,
      reason: params.reason,
      ...(params.metadata ?? {}),
    },
  });

  return updated;
}

export async function insertEvidenceSnapshots(
  inputs: InsertEvidenceInput[]
): Promise<EvidenceSnapshot[]> {
  if (inputs.length === 0) return [];
  const { configured, client } = getSupabaseServerClient();

  if (!configured || !client) {
    const store = getPreviewStore();
    const now = new Date().toISOString();
    const created: EvidenceSnapshot[] = inputs.map((item) => ({
      id: randomUUID(),
      proposalId: item.proposalId ?? null,
      opportunityId: item.opportunityId ?? null,
      agentType: item.agentType,
      metricName: item.metricName,
      metricValue: item.metricValue,
      metricUnit: item.metricUnit,
      dataStatus: item.dataStatus,
      source: item.source,
      endpointRef: item.endpointRef,
      rawPayload: item.rawPayload ?? {},
      observedAt: item.observedAt,
      createdAt: now,
    }));
    store.evidenceSnapshots.push(...created);
    return created;
  }

  const rows = inputs.map((item) => ({
    proposal_id: item.proposalId ?? null,
    opportunity_id: item.opportunityId ?? null,
    agent_type: item.agentType,
    metric_name: item.metricName,
    metric_value: item.metricValue,
    metric_unit: item.metricUnit,
    data_status: item.dataStatus,
    source: item.source,
    endpoint_ref: item.endpointRef,
    raw_payload: item.rawPayload ?? {},
    observed_at: item.observedAt,
  }));

  const { data, error } = await client
    .from("evidence_snapshots")
    .insert(rows)
    .select("*")
    .returns<EvidenceRow[]>();

  if (error) {
    throw new Error(`Failed to persist evidence snapshots: ${error.message}`);
  }
  return (data ?? []).map(mapEvidenceRow);
}

export async function insertAgentReport(input: InsertAgentReportInput): Promise<AgentReport> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    const record: AgentReport = {
      id: randomUUID(),
      proposalId: input.proposalId,
      agentType: input.agentType,
      modelId: input.modelId,
      recommendation: input.recommendation,
      confidence: input.confidence,
      summary: input.summary,
      reasoning: input.reasoning,
      evidenceIds: input.evidenceIds,
      createdAt: new Date().toISOString(),
    };
    store.agentReports.push(record);
    return record;
  }

  const { data, error } = await client
    .from("agent_reports")
    .insert({
      proposal_id: input.proposalId,
      agent_type: input.agentType,
      model_id: input.modelId,
      recommendation: input.recommendation,
      confidence: input.confidence,
      summary: input.summary,
      reasoning: input.reasoning,
      evidence_ids: input.evidenceIds,
    })
    .select("*")
    .single<AgentReportRow>();

  if (error || !data) {
    throw new Error(`Failed to persist agent report: ${error?.message ?? "unknown error"}`);
  }
  return mapAgentReportRow(data);
}

export async function upsertRiskAssessment(
  input: UpsertRiskAssessmentInput
): Promise<RiskAssessment> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    const existingIdx = store.riskAssessments.findIndex((r) => r.proposalId === input.proposalId);
    const record: RiskAssessment = {
      id: existingIdx >= 0 ? store.riskAssessments[existingIdx]!.id : randomUUID(),
      proposalId: input.proposalId,
      agentReportId: input.agentReportId,
      riskScore: input.riskScore,
      classification: input.classification,
      decision: input.decision,
      objections: input.objections,
      policyViolations: input.policyViolations,
      reasonsToReject: input.reasonsToReject,
      reconsiderationConditions: input.reconsiderationConditions,
      isBlocking: input.isBlocking,
      createdAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      store.riskAssessments[existingIdx] = record;
    } else {
      store.riskAssessments.push(record);
    }
    return record;
  }

  const { data, error } = await client
    .from("risk_assessments")
    .upsert(
      {
        proposal_id: input.proposalId,
        agent_report_id: input.agentReportId,
        risk_score: input.riskScore,
        classification: input.classification,
        decision: input.decision,
        objections: input.objections,
        policy_violations: input.policyViolations,
        reasons_to_reject: input.reasonsToReject,
        reconsideration_conditions: input.reconsiderationConditions,
        is_blocking: input.isBlocking,
      },
      { onConflict: "proposal_id" }
    )
    .select("*")
    .single<RiskAssessmentRow>();

  if (error || !data) {
    throw new Error(`Failed to persist risk assessment: ${error?.message ?? "unknown error"}`);
  }
  return mapRiskRow(data);
}

export async function upsertTreasurerProposal(
  input: UpsertTreasurerProposalInput
): Promise<TreasurerProposalRecord> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    const existingIdx = store.treasurerProposals.findIndex((t) => t.proposalId === input.proposalId);
    const record: TreasurerProposalRecord = {
      id: existingIdx >= 0 ? store.treasurerProposals[existingIdx]!.id : randomUUID(),
      proposalId: input.proposalId,
      committeeId: input.committeeId,
      agentReportId: input.agentReportId,
      proposedAllocationUsd: input.proposedAllocationUsd,
      estimatedTradeSizeUsd: input.estimatedTradeSizeUsd,
      estimatedTokenQuantity: input.estimatedTokenQuantity,
      marketPriceUsd: input.marketPriceUsd,
      marketPriceObservedAt: input.marketPriceObservedAt,
      swapQuoteStatus: input.swapQuoteStatus,
      quoteSource: input.quoteSource,
      routeId: input.routeId,
      estimatedSlippageBps: input.estimatedSlippageBps,
      executionAssumptions: input.executionAssumptions,
      validationChecks: input.validationChecks,
      isBlocked: input.isBlocked,
      blockingReason: input.blockingReason,
      createdAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      store.treasurerProposals[existingIdx] = record;
    } else {
      store.treasurerProposals.push(record);
    }
    return record;
  }

  const { data, error } = await client
    .from("treasurer_proposals")
    .upsert(
      {
        proposal_id: input.proposalId,
        committee_id: input.committeeId,
        agent_report_id: input.agentReportId,
        proposed_allocation_usd: input.proposedAllocationUsd,
        estimated_trade_size_usd: input.estimatedTradeSizeUsd,
        estimated_token_quantity: input.estimatedTokenQuantity,
        market_price_usd: input.marketPriceUsd,
        market_price_observed_at: input.marketPriceObservedAt,
        swap_quote_status: input.swapQuoteStatus,
        quote_source: input.quoteSource,
        route_id: input.routeId,
        estimated_slippage_bps: input.estimatedSlippageBps,
        execution_assumptions: input.executionAssumptions,
        validation_checks: input.validationChecks,
        is_blocked: input.isBlocked,
        blocking_reason: input.blockingReason,
      },
      { onConflict: "proposal_id" }
    )
    .select("*")
    .single<TreasurerProposalRow>();

  if (error || !data) {
    throw new Error(`Failed to persist treasurer proposal: ${error?.message ?? "unknown error"}`);
  }
  return mapTreasurerRow(data);
}

export async function createAgentExecution(
  input: CreateAgentExecutionInput
): Promise<AgentExecutionRecord> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    const record: AgentExecutionRecord = {
      id: randomUUID(),
      committeeId: input.committeeId,
      proposalId: input.proposalId,
      threadId: input.threadId,
      agentType: input.agentType,
      stepOrder: input.stepOrder,
      attempt: input.attempt,
      status: "running",
      modelId: input.modelId,
      inputSummary: input.inputSummary,
      outputSummary: null,
      errorMessage: null,
      startedAt: new Date().toISOString(),
      completedAt: null,
    };
    store.agentExecutions.push(record);
    return record;
  }

  const { data, error } = await client
    .from("agent_executions")
    .insert({
      committee_id: input.committeeId,
      proposal_id: input.proposalId,
      thread_id: input.threadId,
      agent_type: input.agentType,
      step_order: input.stepOrder,
      attempt: input.attempt,
      status: "running",
      model_id: input.modelId,
      input_summary: input.inputSummary,
    })
    .select("*")
    .single<AgentExecutionRow>();

  if (error || !data) {
    throw new Error(`Failed to create agent execution record: ${error?.message ?? "unknown error"}`);
  }
  return mapExecutionRow(data);
}

export async function completeAgentExecution(params: {
  id: string;
  status: "completed" | "failed" | "skipped" | "interrupted";
  outputSummary: Record<string, unknown> | null;
  errorMessage?: string | null;
  modelId?: string;
}): Promise<AgentExecutionRecord> {
  const completedAt = new Date().toISOString();
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    const existing = store.agentExecutions.find((e) => e.id === params.id);
    if (!existing) {
      throw new Error(`Agent execution ${params.id} not found`);
    }
    existing.status = params.status;
    existing.outputSummary = params.outputSummary;
    existing.errorMessage = params.errorMessage ?? null;
    if (params.modelId) existing.modelId = params.modelId;
    existing.completedAt = completedAt;
    return existing;
  }

  const patch: Record<string, unknown> = {
    status: params.status,
    output_summary: params.outputSummary,
    error_message: params.errorMessage ?? null,
    completed_at: completedAt,
  };
  if (params.modelId) patch.model_id = params.modelId;

  const { data, error } = await client
    .from("agent_executions")
    .update(patch)
    .eq("id", params.id)
    .select("*")
    .single<AgentExecutionRow>();

  if (error || !data) {
    throw new Error(`Failed to complete agent execution record: ${error?.message ?? "unknown error"}`);
  }
  return mapExecutionRow(data);
}

export async function claimProposalForResearch(params: {
  proposalId: string;
  allowedFromStatuses: ProposalStatus[];
  policyVersionId: string;
  proposedAmountUsd?: number;
  changedBy: string;
  reason: string;
}): Promise<{ claimed: true; proposal: ProposalRecord } | { claimed: false; currentStatus: ProposalStatus }> {
  const { configured, client } = getSupabaseServerClient();
  const now = new Date().toISOString();

  if (!configured || !client) {
    const store = getPreviewStore();
    const existing = store.proposals.find((p) => p.id === params.proposalId);
    if (!existing) {
      throw new Error(`Proposal ${params.proposalId} not found`);
    }
    if (!params.allowedFromStatuses.includes(existing.status)) {
      return { claimed: false, currentStatus: existing.status };
    }
    const fromStatus = existing.status;
    existing.status = "researching";
    existing.policyVersionId = params.policyVersionId;
    if (params.proposedAmountUsd !== undefined) {
      existing.proposedAmountUsd = params.proposedAmountUsd;
    }
    existing.blockedReason = null;
    existing.updatedAt = now;

    store.proposalStatusChanges.push({
      id: randomUUID(),
      proposalId: params.proposalId,
      fromStatus,
      toStatus: "researching",
      changedBy: params.changedBy,
      reason: params.reason,
      metadata: { policyVersionId: params.policyVersionId },
      createdAt: now,
    });

    await appendAuditEvent({
      committeeId: existing.committeeId,
      proposalId: existing.id,
      eventType: "PROPOSAL_STATUS_CHANGED",
      actor: params.changedBy,
      eventData: {
        fromStatus,
        toStatus: "researching",
        reason: params.reason,
        policyVersionId: params.policyVersionId,
      },
    });

    return { claimed: true, proposal: existing };
  }

  const patch: Record<string, unknown> = {
    status: "researching",
    policy_version_id: params.policyVersionId,
    blocked_reason: null,
    updated_at: now,
  };
  if (params.proposedAmountUsd !== undefined) {
    patch.proposed_amount_usd = params.proposedAmountUsd;
  }

  const { data: priorRow } = await client
    .from("proposals")
    .select("status")
    .eq("id", params.proposalId)
    .in("status", params.allowedFromStatuses)
    .maybeSingle<{ status: ProposalStatus }>();

  const { data: claimedRows, error: claimErr } = await client
    .from("proposals")
    .update(patch)
    .eq("id", params.proposalId)
    .in("status", params.allowedFromStatuses)
    .select("*")
    .returns<ProposalRow[]>();

  if (claimErr) {
    throw new Error(`Failed to lock proposal for research: ${claimErr.message}`);
  }

  const claimedRow = claimedRows?.[0];
  if (!claimedRow) {
    const { data: current, error: currErr } = await client
      .from("proposals")
      .select("status")
      .eq("id", params.proposalId)
      .maybeSingle<{ status: ProposalStatus }>();
    if (currErr || !current) {
      throw new Error(`Proposal ${params.proposalId} not found`);
    }
    return { claimed: false, currentStatus: current.status };
  }

  const updated = mapProposalRow(claimedRow);
  const { error: chgErr } = await client.from("proposal_status_changes").insert({
    proposal_id: params.proposalId,
    from_status: priorRow?.status ?? null,
    to_status: "researching",
    changed_by: params.changedBy,
    reason: params.reason,
    metadata: { policyVersionId: params.policyVersionId },
  });
  if (chgErr) {
    throw new Error(`Failed to record research lock transition: ${chgErr.message}`);
  }

  await appendAuditEvent({
    committeeId: updated.committeeId,
    proposalId: updated.id,
    eventType: "PROPOSAL_STATUS_CHANGED",
    actor: params.changedBy,
    eventData: {
      fromStatus: priorRow?.status ?? null,
      toStatus: "researching",
      reason: params.reason,
      policyVersionId: params.policyVersionId,
    },
  });

  return { claimed: true, proposal: updated };
}

export async function clearTreasurerProposal(proposalId: string): Promise<void> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    store.treasurerProposals = store.treasurerProposals.filter((t) => t.proposalId !== proposalId);
    return;
  }

  const { error } = await client.from("treasurer_proposals").delete().eq("proposal_id", proposalId);
  if (error) {
    throw new Error(`Failed to clear stale treasurer proposal: ${error.message}`);
  }
}

export async function clearRiskAssessment(proposalId: string): Promise<void> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    store.riskAssessments = store.riskAssessments.filter((r) => r.proposalId !== proposalId);
    return;
  }

  const { error } = await client.from("risk_assessments").delete().eq("proposal_id", proposalId);
  if (error) {
    throw new Error(`Failed to clear stale risk assessment: ${error.message}`);
  }
}

export async function updateProposalTokenAddressIfUnavailable(
  proposalId: string,
  discoveredMint: string
): Promise<void> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    const existing = store.proposals.find((p) => p.id === proposalId);
    if (existing && existing.tokenAddress.startsWith("unavailable:")) {
      existing.tokenAddress = discoveredMint;
    }
    return;
  }

  await client
    .from("proposals")
    .update({ token_address: discoveredMint })
    .eq("id", proposalId)
    .like("token_address", "unavailable:%");
}

export async function listProposals(params: {
  committeeId: string;
  status?: ProposalStatus;
  limit?: number;
}): Promise<ProposalSummary[]> {
  const limit = params.limit ?? 30;
  const { configured, client } = getSupabaseServerClient();

  if (!configured || !client) {
    const store = getPreviewStore();
    const filtered = store.proposals
      .filter((p) => p.committeeId === params.committeeId)
      .filter((p) => (params.status ? p.status === params.status : true))
      .slice(0, limit);

    return filtered.map((p) => {
      const latestAnalyst = store.agentReports
        .filter((r) => r.proposalId === p.id && r.agentType === "analyst")
        .at(-1);
      const risk = store.riskAssessments.find((r) => r.proposalId === p.id);
      const latestRiskReport = store.agentReports
        .filter((r) => r.proposalId === p.id && r.agentType === "risk")
        .at(-1);
      const disagreement =
        typeof latestRiskReport?.reasoning?.disagreementWithAnalyst === "string"
          ? latestRiskReport.reasoning.disagreementWithAnalyst
          : null;

      return {
        ...p,
        latestAnalystRecommendation: latestAnalyst?.recommendation ?? null,
        riskClassification: risk?.classification ?? null,
        riskRecommendation: risk?.decision ?? null,
        disagreementSummary: disagreement,
      };
    });
  }

  let query = client
    .from("proposals")
    .select("*")
    .eq("committee_id", params.committeeId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (params.status) {
    query = query.eq("status", params.status);
  }

  const { data: proposalRows, error: propErr } = await query.returns<ProposalRow[]>();
  if (propErr) {
    throw new Error(`Failed to list proposals: ${propErr.message}`);
  }

  const proposals = (proposalRows ?? []).map(mapProposalRow);
  if (proposals.length === 0) return [];

  const proposalIds = proposals.map((p) => p.id);
  const [reportsRes, riskRes] = await Promise.all([
    client
      .from("agent_reports")
      .select("*")
      .in("proposal_id", proposalIds)
      .order("created_at", { ascending: false })
      .returns<AgentReportRow[]>(),
    client
      .from("risk_assessments")
      .select("*")
      .in("proposal_id", proposalIds)
      .returns<RiskAssessmentRow[]>(),
  ]);

  if (reportsRes.error) throw new Error(`Failed to fetch agent reports: ${reportsRes.error.message}`);
  if (riskRes.error) throw new Error(`Failed to fetch risk assessments: ${riskRes.error.message}`);

  const reportsByProposal = new Map<string, AgentReport[]>();
  for (const r of (reportsRes.data ?? []).map(mapAgentReportRow)) {
    const arr = reportsByProposal.get(r.proposalId) ?? [];
    arr.push(r);
    reportsByProposal.set(r.proposalId, arr);
  }
  const riskByProposal = new Map((riskRes.data ?? []).map(mapRiskRow).map((r) => [r.proposalId, r]));

  return proposals.map((p) => {
    const reports = reportsByProposal.get(p.id) ?? [];
    const latestAnalyst = reports.find((r) => r.agentType === "analyst");
    const latestRiskReport = reports.find((r) => r.agentType === "risk");
    const risk = riskByProposal.get(p.id);
    const disagreement =
      typeof latestRiskReport?.reasoning?.disagreementWithAnalyst === "string"
        ? latestRiskReport.reasoning.disagreementWithAnalyst
        : null;

    return {
      ...p,
      latestAnalystRecommendation: latestAnalyst?.recommendation ?? null,
      riskClassification: risk?.classification ?? null,
      riskRecommendation: risk?.decision ?? null,
      disagreementSummary: disagreement,
    };
  });
}

export async function getCommitteeProposalBundle(
  proposalId: string
): Promise<CommitteeProposalBundle | null> {
  const { configured, client } = getSupabaseServerClient();

  if (!configured || !client) {
    const store = getPreviewStore();
    const proposal = store.proposals.find((p) => p.id === proposalId);
    if (!proposal) return null;
    const overview = await getCommitteeOverview();
    const policyVersion =
      store.policies.find((p) => p.id === proposal.policyVersionId) ?? overview.activePolicy;
    const approvalRequest =
      store.approvalRequests.find((r) => r.proposalId === proposalId && r.status === "pending") ??
      store.approvalRequests.find((r) => r.proposalId === proposalId) ??
      null;
    const votes = await listVotesForProposal(proposalId, overview.members);
    return {
      proposal,
      policyVersion,
      evidenceSnapshots: store.evidenceSnapshots.filter((e) => e.proposalId === proposalId),
      agentReports: store.agentReports.filter((r) => r.proposalId === proposalId),
      riskAssessment: store.riskAssessments.find((r) => r.proposalId === proposalId) ?? null,
      treasurerProposal: store.treasurerProposals.find((t) => t.proposalId === proposalId) ?? null,
      agentExecutions: store.agentExecutions
        .filter((e) => e.proposalId === proposalId)
        .sort((a, b) => a.stepOrder - b.stepOrder),
      statusChanges: store.proposalStatusChanges.filter((s) => s.proposalId === proposalId),
      approvalRequest,
      votes,
      auditEvents: store.auditEvents.filter((a) => a.proposalId === proposalId),
      transactions: store.transactions.filter((t) => t.proposalId === proposalId),
    };
  }

  const { data: proposalRow, error: propErr } = await client
    .from("proposals")
    .select("*")
    .eq("id", proposalId)
    .maybeSingle<ProposalRow>();

  if (propErr) {
    throw new Error(`Failed to fetch proposal ${proposalId}: ${propErr.message}`);
  }
  if (!proposalRow) return null;

  const proposal = mapProposalRow(proposalRow);

  const [
    policyRes,
    evidenceRes,
    reportsRes,
    riskRes,
    treasurerRes,
    executionsRes,
    statusChangesRes,
    approvalReqRes,
    votesRes,
    membersRes,
    auditRes,
    txRes,
  ] = await Promise.all([
    client
      .from("treasury_policies")
      .select("*")
      .eq("id", proposal.policyVersionId)
      .single<PolicyRow>(),
    client
      .from("evidence_snapshots")
      .select("*")
      .eq("proposal_id", proposalId)
      .order("created_at", { ascending: true })
      .returns<EvidenceRow[]>(),
    client
      .from("agent_reports")
      .select("*")
      .eq("proposal_id", proposalId)
      .order("created_at", { ascending: true })
      .returns<AgentReportRow[]>(),
    client
      .from("risk_assessments")
      .select("*")
      .eq("proposal_id", proposalId)
      .maybeSingle<RiskAssessmentRow>(),
    client
      .from("treasurer_proposals")
      .select("*")
      .eq("proposal_id", proposalId)
      .maybeSingle<TreasurerProposalRow>(),
    client
      .from("agent_executions")
      .select("*")
      .eq("proposal_id", proposalId)
      .order("step_order", { ascending: true })
      .returns<AgentExecutionRow[]>(),
    client
      .from("proposal_status_changes")
      .select("*")
      .eq("proposal_id", proposalId)
      .order("created_at", { ascending: true })
      .returns<StatusChangeRow[]>(),
    client
      .from("approval_requests")
      .select("*")
      .eq("proposal_id", proposalId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<{
        id: string;
        committee_id: string;
        proposal_id: string;
        policy_version_id: string;
        autonomy_tier: AutonomyTier;
        required_signers: number;
        collected_signers: number;
        requested_amount_usd: number | string;
        status: "pending" | "approved" | "rejected" | "superseded";
        policy_decision: "ALLOWED" | "REQUIRES_HUMAN_APPROVAL" | "REQUIRES_SECOND_APPROVAL" | "BLOCKED";
        policy_reasons: string[];
        created_at: string;
        resolved_at: string | null;
      }>(),
    client
      .from("votes")
      .select("*")
      .eq("proposal_id", proposalId)
      .order("created_at", { ascending: true })
      .returns<
        Array<{
          id: string;
          proposal_id: string;
          member_id: string;
          decision: "approve" | "reject" | "request_research";
          approved_amount_usd: number | string | null;
          comment: string;
          wallet_signature: string;
          created_at: string;
        }>
      >(),
    client
      .from("members")
      .select("id, wallet_address, display_name, role")
      .eq("committee_id", proposal.committeeId)
      .returns<
        Array<{ id: string; wallet_address: string; display_name: string; role: "chair" | "signer" | "observer" }>
      >(),
    client
      .from("audit_events")
      .select("*")
      .eq("proposal_id", proposalId)
      .order("sequence_no", { ascending: true })
      .returns<AuditRow[]>(),
    client
      .from("transactions")
      .select("*")
      .eq("proposal_id", proposalId)
      .order("created_at", { ascending: false })
      .returns<TransactionRow[]>(),
  ]);

  if (policyRes.error || !policyRes.data) {
    throw new Error(`Failed to load proposal policy: ${policyRes.error?.message ?? "not found"}`);
  }
  if (evidenceRes.error) throw new Error(`Failed to load evidence: ${evidenceRes.error.message}`);
  if (reportsRes.error) throw new Error(`Failed to load reports: ${reportsRes.error.message}`);
  if (riskRes.error) throw new Error(`Failed to load risk assessment: ${riskRes.error.message}`);
  if (treasurerRes.error) throw new Error(`Failed to load treasurer proposal: ${treasurerRes.error.message}`);
  if (executionsRes.error) throw new Error(`Failed to load agent executions: ${executionsRes.error.message}`);
  if (statusChangesRes.error) throw new Error(`Failed to load status changes: ${statusChangesRes.error.message}`);
  if (auditRes.error) throw new Error(`Failed to load audit events: ${auditRes.error.message}`);
  if (txRes.error) throw new Error(`Failed to load transactions: ${txRes.error.message}`);

  const p = policyRes.data;
  const policyVersion: TreasuryPolicy = {
    id: p.id,
    committeeId: p.committee_id,
    version: p.version,
    maxTradeSizeUsd: Number(p.max_trade_size_usd),
    maxSingleTradePct: p.max_single_trade_pct === null ? 20 : Number(p.max_single_trade_pct),
    maxTokenExposurePct: Number(p.max_token_exposure_pct),
    minStablecoinReserveUsd: Number(p.min_stablecoin_reserve_usd),
    minLiquidityUsd: p.min_liquidity_usd === null ? 0 : Number(p.min_liquidity_usd),
    maxSlippageBps: p.max_slippage_bps,
    maxPriceAgeSeconds: p.max_price_age_seconds ?? 120,
    dailySpendingLimitUsd: Number(p.daily_spending_limit_usd),
    smallAutoLimitUsd: Number(p.small_auto_limit_usd),
    mediumChairLimitUsd: Number(p.medium_chair_limit_usd),
    autoExecutionEnabled: p.auto_execution_enabled,
    approvedTokens: p.approved_tokens ?? [],
    approvedRoutes: p.approved_routes ?? [],
    supportedNetworks:
      Array.isArray(p.supported_networks) && p.supported_networks.length > 0
        ? p.supported_networks
        : ["devnet"],
    createdBy: p.created_by,
    changeReason: p.change_reason,
    isActive: p.is_active,
    createdAt: p.created_at,
  };

  const memberById = new Map((membersRes.data ?? []).map((m) => [m.id, m]));
  const approvalRow = approvalReqRes.data;

  return {
    proposal,
    policyVersion,
    evidenceSnapshots: (evidenceRes.data ?? []).map(mapEvidenceRow),
    agentReports: (reportsRes.data ?? []).map(mapAgentReportRow),
    riskAssessment: riskRes.data ? mapRiskRow(riskRes.data) : null,
    treasurerProposal: treasurerRes.data ? mapTreasurerRow(treasurerRes.data) : null,
    agentExecutions: (executionsRes.data ?? []).map(mapExecutionRow),
    statusChanges: (statusChangesRes.data ?? []).map(mapStatusChangeRow),
    approvalRequest: approvalRow
      ? {
          id: approvalRow.id,
          committeeId: approvalRow.committee_id,
          proposalId: approvalRow.proposal_id,
          policyVersionId: approvalRow.policy_version_id,
          autonomyTier: approvalRow.autonomy_tier,
          requiredSigners: approvalRow.required_signers,
          collectedSigners: approvalRow.collected_signers,
          requestedAmountUsd: Number(approvalRow.requested_amount_usd),
          status: approvalRow.status,
          policyDecision: approvalRow.policy_decision,
          policyReasons: approvalRow.policy_reasons ?? [],
          createdAt: approvalRow.created_at,
          resolvedAt: approvalRow.resolved_at,
        }
      : null,
    votes: (votesRes.data ?? []).map((v) => {
      const m = memberById.get(v.member_id);
      return {
        id: v.id,
        proposalId: v.proposal_id,
        memberId: v.member_id,
        walletAddress: m?.wallet_address,
        memberRole: m?.role,
        displayName: m?.display_name,
        decision: v.decision,
        approvedAmountUsd: v.approved_amount_usd === null ? null : Number(v.approved_amount_usd),
        comment: v.comment,
        walletSignature: v.wallet_signature,
        createdAt: v.created_at,
      };
    }),
    auditEvents: (auditRes.data ?? []).map((row) => ({
      id: row.id,
      committeeId: row.committee_id,
      proposalId: row.proposal_id,
      sequenceNo: Number(row.sequence_no),
      eventType: row.event_type,
      actor: row.actor,
      eventData: row.event_data ?? {},
      prevHash: row.prev_hash,
      eventHash: row.event_hash,
      createdAt: row.created_at,
    })),
    transactions: (txRes.data ?? []).map((tx) => ({
      id: tx.id,
      proposalId: tx.proposal_id,
      committeeId: tx.committee_id,
      executionMode: tx.execution_mode,
      routeId: tx.route_id,
      squadsTransactionIndex: tx.squads_transaction_index,
      squadsProposalPda: tx.squads_proposal_pda,
      squadsTxStatus: tx.squads_tx_status,
      transactionSignature: tx.transaction_signature,
      inputMint: tx.input_mint,
      outputMint: tx.output_mint,
      amountUsd: Number(tx.amount_usd),
      inputAmountRaw: tx.input_amount_raw,
      expectedOutputRaw: tx.expected_output_raw,
      quotePriceUsd: Number(tx.quote_price_usd),
      marketRefPriceUsd: Number(tx.market_ref_price_usd),
      expectedSlippageBps: tx.expected_slippage_bps,
      quoteFetchedAt: tx.quote_fetched_at,
      idempotencyKey: tx.idempotency_key,
      status: tx.status,
      simulationStatus: tx.simulation_status ?? "not_simulated",
      simulationLogs: Array.isArray(tx.simulation_logs) ? tx.simulation_logs : [],
      simulationUnitsConsumed: tx.simulation_units_consumed,
      simulationError: tx.simulation_error,
      simulatedAt: tx.simulated_at,
      explorerUrl: tx.explorer_url,
      quoteHash: tx.quote_hash,
      preparedTxBase64: tx.prepared_tx_base64,
      preparedMessageSha256: tx.prepared_message_sha256,
      errorMessage: tx.error_message,
      createdAt: tx.created_at,
      confirmedAt: tx.confirmed_at,
    })),
  };
}

export async function listEvidenceSnapshots(params: {
  proposalId?: string;
  opportunityId?: string;
  limit?: number;
}): Promise<EvidenceSnapshot[]> {
  const limit = params.limit ?? 100;
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    return store.evidenceSnapshots
      .filter((e) => (params.proposalId ? e.proposalId === params.proposalId : true))
      .filter((e) => (params.opportunityId ? e.opportunityId === params.opportunityId : true))
      .slice(-limit)
      .reverse();
  }

  let query = client
    .from("evidence_snapshots")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (params.proposalId) query = query.eq("proposal_id", params.proposalId);
  if (params.opportunityId) query = query.eq("opportunity_id", params.opportunityId);

  const { data, error } = await query.returns<EvidenceRow[]>();
  if (error) throw new Error(`Failed to list evidence snapshots: ${error.message}`);
  return (data ?? []).map(mapEvidenceRow);
}

export async function listAgentReports(params: {
  proposalId?: string;
  agentType?: AgentKind;
  limit?: number;
}): Promise<AgentReport[]> {
  const limit = params.limit ?? 50;
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    return store.agentReports
      .filter((r) => (params.proposalId ? r.proposalId === params.proposalId : true))
      .filter((r) => (params.agentType ? r.agentType === params.agentType : true))
      .slice(-limit)
      .reverse();
  }

  let query = client
    .from("agent_reports")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (params.proposalId) query = query.eq("proposal_id", params.proposalId);
  if (params.agentType) query = query.eq("agent_type", params.agentType);

  const { data, error } = await query.returns<AgentReportRow[]>();
  if (error) throw new Error(`Failed to list agent reports: ${error.message}`);
  return (data ?? []).map(mapAgentReportRow);
}

export async function listAgentExecutions(params: {
  committeeId: string;
  proposalId?: string;
  limit?: number;
}): Promise<AgentExecutionRecord[]> {
  const limit = params.limit ?? 50;
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    return store.agentExecutions
      .filter((e) => e.committeeId === params.committeeId)
      .filter((e) => (params.proposalId ? e.proposalId === params.proposalId : true))
      .slice(-limit)
      .reverse();
  }

  let query = client
    .from("agent_executions")
    .select("*")
    .eq("committee_id", params.committeeId)
    .order("started_at", { ascending: false })
    .limit(limit);

  if (params.proposalId) query = query.eq("proposal_id", params.proposalId);

  const { data, error } = await query.returns<AgentExecutionRow[]>();
  if (error) throw new Error(`Failed to list agent executions: ${error.message}`);
  return (data ?? []).map(mapExecutionRow);
}
