import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { updateProposalStatus } from "@/lib/db/intelligence-repo";
import { getPreviewStore } from "@/lib/db/preview-store";
import { getSupabaseServerClient } from "@/lib/db/supabase";
import type {
  ApprovalRequestRecord,
  ApprovedTokenConfig,
  AutonomyTier,
  Committee,
  Member,
  MemberRole,
  PolicyDecision,
  TransactionSummary,
  TreasuryPolicy,
  VoteDecision,
  VoteRecord,
} from "@/types/domain";

export class DuplicateExecutionError extends Error {
  readonly code = "ERR_INVALID_STATE";

  constructor(message: string) {
    super(message);
    this.name = "DuplicateExecutionError";
  }
}

interface PolicyDbRow {
  id: string;
  committee_id: string;
  version: number;
  max_trade_size_usd: number | string;
  max_single_trade_pct?: number | string;
  max_token_exposure_pct: number | string;
  min_stablecoin_reserve_usd: number | string;
  min_liquidity_usd?: number | string;
  max_slippage_bps: number;
  max_price_age_seconds?: number;
  daily_spending_limit_usd: number | string;
  small_auto_limit_usd: number | string;
  medium_chair_limit_usd: number | string;
  auto_execution_enabled: boolean;
  approved_tokens: ApprovedTokenConfig[];
  approved_routes: string[];
  supported_networks?: string[];
  created_by: string;
  change_reason: string;
  is_active: boolean;
  created_at: string;
}

interface ApprovalRequestDbRow {
  id: string;
  committee_id: string;
  proposal_id: string;
  policy_version_id: string;
  autonomy_tier: AutonomyTier;
  required_signers: number;
  collected_signers: number;
  requested_amount_usd: number | string;
  status: ApprovalRequestRecord["status"];
  policy_decision: PolicyDecision;
  policy_reasons: string[];
  created_at: string;
  resolved_at: string | null;
}

interface VoteDbRow {
  id: string;
  proposal_id: string;
  member_id: string;
  decision: VoteDecision;
  approved_amount_usd: number | string | null;
  comment: string;
  wallet_signature: string;
  created_at: string;
}

interface TransactionDbRow {
  id: string;
  proposal_id: string;
  committee_id: string;
  execution_mode: TransactionSummary["executionMode"];
  route_id: string;
  squads_transaction_index: number | null;
  squads_proposal_pda: string | null;
  squads_tx_status?: string | null;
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
  simulation_status?: TransactionSummary["simulationStatus"];
  simulation_logs?: string[];
  simulation_units_consumed?: number | null;
  simulation_error?: string | null;
  simulated_at?: string | null;
  explorer_url?: string | null;
  quote_hash?: string | null;
  prepared_tx_base64?: string | null;
  prepared_message_sha256?: string | null;
  error_message: string | null;
  created_at: string;
  confirmed_at: string | null;
}

export async function consumeAuthNonce(params: {
  walletAddress: string;
  nonce: string;
  expiresAtIso: string;
}): Promise<boolean> {
  const { configured, client } = getSupabaseServerClient();
  const key = `${params.walletAddress}|${params.nonce}`;

  if (!configured || !client) {
    const store = getPreviewStore();
    if (store.authNonces.has(key)) {
      return false;
    }
    store.authNonces.add(key);
    return true;
  }

  const { error } = await client.from("auth_nonces").insert({
    wallet_address: params.walletAddress,
    nonce: params.nonce,
    expires_at: params.expiresAtIso,
  });

  if (error?.code === "23505") {
    return false;
  }
  if (error) {
    throw new Error(`Failed to persist single-use auth nonce: ${error.message}`);
  }
  return true;
}

export async function clearVotesForProposal(proposalId: string): Promise<void> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    store.votes = store.votes.filter((v) => v.proposalId !== proposalId);
    return;
  }

  const { error } = await client.from("votes").delete().eq("proposal_id", proposalId);
  if (error) {
    throw new Error(`Failed to clear stale votes for proposal ${proposalId}: ${error.message}`);
  }
}

export async function supersedePendingApprovalRequests(proposalId: string): Promise<void> {
  const now = new Date().toISOString();
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    for (const r of store.approvalRequests) {
      if (r.proposalId === proposalId && r.status === "pending") {
        r.status = "superseded";
        r.resolvedAt = now;
      }
    }
    return;
  }

  const { error } = await client
    .from("approval_requests")
    .update({ status: "superseded", resolved_at: now })
    .eq("proposal_id", proposalId)
    .eq("status", "pending");

  if (error) {
    throw new Error(`Failed to supersede pending approval requests: ${error.message}`);
  }
}

function mapPolicyRow(row: PolicyDbRow): TreasuryPolicy {
  return {
    id: row.id,
    committeeId: row.committee_id,
    version: row.version,
    maxTradeSizeUsd: Number(row.max_trade_size_usd),
    maxSingleTradePct: Number(row.max_single_trade_pct ?? 20),
    maxTokenExposurePct: Number(row.max_token_exposure_pct),
    minStablecoinReserveUsd: Number(row.min_stablecoin_reserve_usd),
    minLiquidityUsd: Number(row.min_liquidity_usd ?? 0),
    maxSlippageBps: row.max_slippage_bps,
    maxPriceAgeSeconds: row.max_price_age_seconds ?? 120,
    dailySpendingLimitUsd: Number(row.daily_spending_limit_usd),
    smallAutoLimitUsd: Number(row.small_auto_limit_usd),
    mediumChairLimitUsd: Number(row.medium_chair_limit_usd),
    autoExecutionEnabled: row.auto_execution_enabled,
    approvedTokens: row.approved_tokens ?? [],
    approvedRoutes: row.approved_routes ?? [],
    supportedNetworks: row.supported_networks ?? ["devnet"],
    createdBy: row.created_by,
    changeReason: row.change_reason,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

function mapApprovalRow(row: ApprovalRequestDbRow): ApprovalRequestRecord {
  return {
    id: row.id,
    committeeId: row.committee_id,
    proposalId: row.proposal_id,
    policyVersionId: row.policy_version_id,
    autonomyTier: row.autonomy_tier,
    requiredSigners: row.required_signers,
    collectedSigners: row.collected_signers,
    requestedAmountUsd: Number(row.requested_amount_usd),
    status: row.status,
    policyDecision: row.policy_decision,
    policyReasons: row.policy_reasons ?? [],
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

function mapTxRow(row: TransactionDbRow): TransactionSummary {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    committeeId: row.committee_id,
    executionMode: row.execution_mode,
    routeId: row.route_id,
    squadsTransactionIndex: row.squads_transaction_index,
    squadsProposalPda: row.squads_proposal_pda,
    squadsTxStatus: row.squads_tx_status ?? null,
    transactionSignature: row.transaction_signature,
    inputMint: row.input_mint,
    outputMint: row.output_mint,
    amountUsd: Number(row.amount_usd),
    inputAmountRaw: row.input_amount_raw,
    expectedOutputRaw: row.expected_output_raw,
    quotePriceUsd: Number(row.quote_price_usd),
    marketRefPriceUsd: Number(row.market_ref_price_usd),
    expectedSlippageBps: row.expected_slippage_bps,
    quoteFetchedAt: row.quote_fetched_at,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    simulationStatus: row.simulation_status ?? "not_simulated",
    simulationLogs: row.simulation_logs ?? [],
    simulationUnitsConsumed: row.simulation_units_consumed ?? null,
    simulationError: row.simulation_error ?? null,
    simulatedAt: row.simulated_at ?? null,
    explorerUrl: row.explorer_url ?? null,
    quoteHash: row.quote_hash ?? null,
    preparedTxBase64: row.prepared_tx_base64 ?? null,
    preparedMessageSha256: row.prepared_message_sha256 ?? null,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
  };
}

export async function listPolicies(committeeId: string): Promise<TreasuryPolicy[]> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    if (store.policies.length === 0) {
      const overview = await getCommitteeOverview();
      return [overview.activePolicy];
    }
    return [...store.policies]
      .filter((p) => p.committeeId === committeeId)
      .sort((a, b) => b.version - a.version);
  }

  const { data, error } = await client
    .from("treasury_policies")
    .select("*")
    .eq("committee_id", committeeId)
    .order("version", { ascending: false })
    .returns<PolicyDbRow[]>();

  if (error) throw new Error(`Failed to list policies: ${error.message}`);
  return (data ?? []).map(mapPolicyRow);
}

export async function createPolicyVersion(params: {
  committeeId: string;
  createdBy: string;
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
  changeReason: string;
}): Promise<TreasuryPolicy> {
  const { configured, client } = getSupabaseServerClient();
  const existing = await listPolicies(params.committeeId);
  const previousActive = existing.find((p) => p.isActive) ?? existing[0];
  const nextVersion = (existing[0]?.version ?? 0) + 1;

  let created: TreasuryPolicy;

  if (!configured || !client) {
    const store = getPreviewStore();
    if (store.policies.length === 0 && previousActive) {
      store.policies.push({ ...previousActive, isActive: false });
    } else {
      for (const p of store.policies) {
        if (p.committeeId === params.committeeId) p.isActive = false;
      }
    }

    created = {
      id: randomUUID(),
      committeeId: params.committeeId,
      version: nextVersion,
      maxTradeSizeUsd: params.maxTradeSizeUsd,
      maxSingleTradePct: params.maxSingleTradePct,
      maxTokenExposurePct: params.maxTokenExposurePct,
      minStablecoinReserveUsd: params.minStablecoinReserveUsd,
      minLiquidityUsd: params.minLiquidityUsd,
      maxSlippageBps: params.maxSlippageBps,
      maxPriceAgeSeconds: params.maxPriceAgeSeconds,
      dailySpendingLimitUsd: params.dailySpendingLimitUsd,
      smallAutoLimitUsd: params.smallAutoLimitUsd,
      mediumChairLimitUsd: params.mediumChairLimitUsd,
      autoExecutionEnabled: params.autoExecutionEnabled,
      approvedTokens: params.approvedTokens,
      approvedRoutes: params.approvedRoutes,
      supportedNetworks: ["devnet"],
      createdBy: params.createdBy,
      changeReason: params.changeReason,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    store.policies.unshift(created);
  } else {
    const { data: rpcData, error: rpcErr } = await client
      .rpc("create_policy_version_atomic", {
        p_committee_id: params.committeeId,
        p_version: nextVersion,
        p_max_trade_size_usd: params.maxTradeSizeUsd,
        p_max_single_trade_pct: params.maxSingleTradePct,
        p_max_token_exposure_pct: params.maxTokenExposurePct,
        p_min_stablecoin_reserve_usd: params.minStablecoinReserveUsd,
        p_min_liquidity_usd: params.minLiquidityUsd,
        p_max_slippage_bps: params.maxSlippageBps,
        p_max_price_age_seconds: params.maxPriceAgeSeconds,
        p_daily_spending_limit_usd: params.dailySpendingLimitUsd,
        p_small_auto_limit_usd: params.smallAutoLimitUsd,
        p_medium_chair_limit_usd: params.mediumChairLimitUsd,
        p_auto_execution_enabled: params.autoExecutionEnabled,
        p_approved_tokens: params.approvedTokens,
        p_approved_routes: params.approvedRoutes,
        p_supported_networks: ["devnet"],
        p_created_by: params.createdBy,
        p_change_reason: params.changeReason,
      })
      .returns<PolicyDbRow[]>();

    if (!rpcErr && Array.isArray(rpcData) && rpcData[0]) {
      created = mapPolicyRow(rpcData[0]);
    } else {
      // Fallback for databases before 0003 RPC installation, with explicit rollback on failure
      const { error: deactErr } = await client
        .from("treasury_policies")
        .update({ is_active: false })
        .eq("committee_id", params.committeeId)
        .eq("is_active", true);

      if (deactErr) {
        throw new Error(`Failed to deactivate prior policy: ${deactErr.message}`);
      }

      const { data, error: insErr } = await client
        .from("treasury_policies")
        .insert({
          committee_id: params.committeeId,
          version: nextVersion,
          max_trade_size_usd: params.maxTradeSizeUsd,
          max_single_trade_pct: params.maxSingleTradePct,
          max_token_exposure_pct: params.maxTokenExposurePct,
          min_stablecoin_reserve_usd: params.minStablecoinReserveUsd,
          min_liquidity_usd: params.minLiquidityUsd,
          max_slippage_bps: params.maxSlippageBps,
          max_price_age_seconds: params.maxPriceAgeSeconds,
          daily_spending_limit_usd: params.dailySpendingLimitUsd,
          small_auto_limit_usd: params.smallAutoLimitUsd,
          medium_chair_limit_usd: params.mediumChairLimitUsd,
          auto_execution_enabled: params.autoExecutionEnabled,
          approved_tokens: params.approvedTokens,
          approved_routes: params.approvedRoutes,
          supported_networks: ["devnet"],
          created_by: params.createdBy,
          change_reason: params.changeReason,
          is_active: true,
        })
        .select("*")
        .single<PolicyDbRow>();

      if (insErr || !data) {
        if (previousActive) {
          await client
            .from("treasury_policies")
            .update({ is_active: true })
            .eq("id", previousActive.id);
        }
        throw new Error(`Failed to insert new policy version: ${insErr?.message ?? "unknown error"}`);
      }
      created = mapPolicyRow(data);
    }
  }

  await appendAuditEvent({
    committeeId: params.committeeId,
    eventType: "POLICY_UPDATED",
    actor: params.createdBy,
    eventData: {
      previousVersion: previousActive?.version ?? null,
      newVersion: created.version,
      maxTradeSizeUsd: created.maxTradeSizeUsd,
      dailySpendingLimitUsd: created.dailySpendingLimitUsd,
      minStablecoinReserveUsd: created.minStablecoinReserveUsd,
      autoExecutionEnabled: created.autoExecutionEnabled,
      changeReason: created.changeReason,
    },
  });

  return created;
}

export async function addOrUpdateCommitteeMember(params: {
  committeeId: string;
  walletAddress: string;
  displayName: string;
  role: MemberRole;
  isActive?: boolean;
  actor: string;
}): Promise<Member> {
  const { configured, client } = getSupabaseServerClient();
  let member: Member;

  if (!configured || !client) {
    const store = getPreviewStore();
    const existing = store.members.find(
      (m) => m.committeeId === params.committeeId && m.walletAddress === params.walletAddress
    );
    if (existing) {
      existing.displayName = params.displayName;
      existing.role = params.role;
      existing.isActive = params.isActive ?? true;
      member = existing;
    } else {
      member = {
        id: randomUUID(),
        committeeId: params.committeeId,
        walletAddress: params.walletAddress,
        displayName: params.displayName,
        role: params.role,
        isActive: params.isActive ?? true,
        createdAt: new Date().toISOString(),
      };
      store.members.push(member);
    }
  } else {
    const { data, error } = await client
      .from("members")
      .upsert(
        {
          committee_id: params.committeeId,
          wallet_address: params.walletAddress,
          display_name: params.displayName,
          role: params.role,
          is_active: params.isActive ?? true,
        },
        { onConflict: "committee_id,wallet_address" }
      )
      .select("*")
      .single<{
        id: string;
        committee_id: string;
        wallet_address: string;
        display_name: string;
        role: MemberRole;
        is_active: boolean;
        created_at: string;
      }>();

    if (error || !data) {
      throw new Error(`Failed to upsert committee member: ${error?.message ?? "unknown error"}`);
    }
    member = {
      id: data.id,
      committeeId: data.committee_id,
      walletAddress: data.wallet_address,
      displayName: data.display_name,
      role: data.role,
      isActive: data.is_active,
      createdAt: data.created_at,
    };
  }

  await appendAuditEvent({
    committeeId: params.committeeId,
    eventType: "COMMITTEE_MEMBER_UPDATED",
    actor: params.actor,
    eventData: {
      walletAddress: member.walletAddress,
      role: member.role,
      displayName: member.displayName,
      isActive: member.isActive,
    },
  });

  return member;
}

export async function updateCommitteeSettings(params: {
  committeeId: string;
  name?: string;
  treasuryAddress?: string;
  multisigAddress?: string;
  restrictedExecutorAddress?: string | null;
  actor: string;
}): Promise<Committee> {
  const { configured, client } = getSupabaseServerClient();
  const current = (await getCommitteeOverview()).committee;

  if (!configured || !client) {
    const store = getPreviewStore();
    const updated: Committee = {
      ...current,
      ...(params.name ? { name: params.name } : {}),
      ...(params.treasuryAddress ? { treasuryAddress: params.treasuryAddress } : {}),
      ...(params.multisigAddress ? { multisigAddress: params.multisigAddress } : {}),
      ...(params.restrictedExecutorAddress !== undefined
        ? { restrictedExecutorAddress: params.restrictedExecutorAddress }
        : {}),
    };
    store.committeeOverride = updated;
    await appendAuditEvent({
      committeeId: params.committeeId,
      eventType: "COMMITTEE_UPDATED",
      actor: params.actor,
      eventData: { name: updated.name, multisigAddress: updated.multisigAddress },
    });
    return updated;
  }

  const patch: Record<string, unknown> = {};
  if (params.name) patch.name = params.name;
  if (params.treasuryAddress) patch.treasury_address = params.treasuryAddress;
  if (params.multisigAddress) patch.multisig_address = params.multisigAddress;
  if (params.restrictedExecutorAddress !== undefined) {
    patch.restricted_executor_address = params.restrictedExecutorAddress;
  }

  const { data, error } = await client
    .from("committees")
    .update(patch)
    .eq("id", params.committeeId)
    .select("*")
    .single<{
      id: string;
      name: string;
      network: "devnet";
      treasury_address: string;
      multisig_address: string;
      restricted_executor_address: string | null;
      base_stablecoin_mint: string;
      created_at: string;
    }>();

  if (error || !data) {
    throw new Error(`Failed to update committee: ${error?.message ?? "unknown error"}`);
  }

  await appendAuditEvent({
    committeeId: params.committeeId,
    eventType: "COMMITTEE_UPDATED",
    actor: params.actor,
    eventData: patch,
  });

  return {
    id: data.id,
    name: data.name,
    network: data.network,
    treasuryAddress: data.treasury_address,
    multisigAddress: data.multisig_address,
    restrictedExecutorAddress: data.restricted_executor_address,
    baseStablecoinMint: data.base_stablecoin_mint,
    createdAt: data.created_at,
  };
}

export async function createOrReplaceApprovalRequest(params: {
  committeeId: string;
  proposalId: string;
  policyVersionId: string;
  autonomyTier: AutonomyTier;
  requiredSigners: number;
  requestedAmountUsd: number;
  policyDecision: PolicyDecision;
  policyReasons: string[];
}): Promise<ApprovalRequestRecord> {
  const { configured, client } = getSupabaseServerClient();
  const now = new Date().toISOString();

  if (!configured || !client) {
    const store = getPreviewStore();
    for (const req of store.approvalRequests) {
      if (req.proposalId === params.proposalId && req.status === "pending") {
        req.status = "superseded";
        req.resolvedAt = now;
      }
    }
    const record: ApprovalRequestRecord = {
      id: randomUUID(),
      committeeId: params.committeeId,
      proposalId: params.proposalId,
      policyVersionId: params.policyVersionId,
      autonomyTier: params.autonomyTier,
      requiredSigners: params.requiredSigners,
      collectedSigners: 0,
      requestedAmountUsd: params.requestedAmountUsd,
      status: params.requiredSigners === 0 && params.policyDecision === "ALLOWED" ? "approved" : "pending",
      policyDecision: params.policyDecision,
      policyReasons: params.policyReasons,
      createdAt: now,
      resolvedAt: params.requiredSigners === 0 && params.policyDecision === "ALLOWED" ? now : null,
    };
    store.approvalRequests.unshift(record);
    return record;
  }

  await client
    .from("approval_requests")
    .update({ status: "superseded", resolved_at: now })
    .eq("proposal_id", params.proposalId)
    .eq("status", "pending");

  const status = params.requiredSigners === 0 && params.policyDecision === "ALLOWED" ? "approved" : "pending";
  const { data, error } = await client
    .from("approval_requests")
    .insert({
      committee_id: params.committeeId,
      proposal_id: params.proposalId,
      policy_version_id: params.policyVersionId,
      autonomy_tier: params.autonomyTier,
      required_signers: params.requiredSigners,
      collected_signers: 0,
      requested_amount_usd: params.requestedAmountUsd,
      status,
      policy_decision: params.policyDecision,
      policy_reasons: params.policyReasons,
      resolved_at: status === "approved" ? now : null,
    })
    .select("*")
    .single<ApprovalRequestDbRow>();

  if (error || !data) {
    throw new Error(`Failed to create approval request: ${error?.message ?? "unknown error"}`);
  }
  return mapApprovalRow(data);
}

export async function listApprovalRequests(params: {
  committeeId: string;
  status?: ApprovalRequestRecord["status"];
  limit?: number;
}): Promise<ApprovalRequestRecord[]> {
  const limit = params.limit ?? 50;
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    return store.approvalRequests
      .filter((r) => r.committeeId === params.committeeId)
      .filter((r) => (params.status ? r.status === params.status : true))
      .slice(0, limit);
  }

  let query = client
    .from("approval_requests")
    .select("*")
    .eq("committee_id", params.committeeId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (params.status) query = query.eq("status", params.status);
  const { data, error } = await query.returns<ApprovalRequestDbRow[]>();
  if (error) throw new Error(`Failed to list approval requests: ${error.message}`);
  return (data ?? []).map(mapApprovalRow);
}

export async function listVotesForProposal(
  proposalId: string,
  members: Member[]
): Promise<VoteRecord[]> {
  const memberById = new Map(members.map((m) => [m.id, m]));
  const { configured, client } = getSupabaseServerClient();

  if (!configured || !client) {
    const store = getPreviewStore();
    return store.votes
      .filter((v) => v.proposalId === proposalId)
      .map((v) => {
        const mem = memberById.get(v.memberId);
        return {
          ...v,
          walletAddress: mem?.walletAddress,
          memberRole: mem?.role,
          displayName: mem?.displayName,
        };
      });
  }

  const { data, error } = await client
    .from("votes")
    .select("*")
    .eq("proposal_id", proposalId)
    .order("created_at", { ascending: true })
    .returns<VoteDbRow[]>();

  if (error) throw new Error(`Failed to list votes: ${error.message}`);
  return (data ?? []).map((row) => {
    const mem = memberById.get(row.member_id);
    return {
      id: row.id,
      proposalId: row.proposal_id,
      memberId: row.member_id,
      walletAddress: mem?.walletAddress,
      memberRole: mem?.role,
      displayName: mem?.displayName,
      decision: row.decision,
      approvedAmountUsd: row.approved_amount_usd === null ? null : Number(row.approved_amount_usd),
      comment: row.comment,
      walletSignature: row.wallet_signature,
      createdAt: row.created_at,
    };
  });
}

export async function recordVoteAndAdvance(params: {
  committeeId: string;
  proposalId: string;
  member: Member;
  decision: VoteDecision;
  approvedAmountUsd?: number;
  comment: string;
  walletSignature: string;
  requiredSigners: number;
  members: Member[];
}): Promise<{
  vote: VoteRecord;
  collectedApprovals: number;
  requiredSigners: number;
  proposalStatus: "awaiting_approval" | "approved" | "rejected" | "needs_more_data";
}> {
  const { configured, client } = getSupabaseServerClient();
  const now = new Date().toISOString();
  let vote: VoteRecord;

  if (!configured || !client) {
    const store = getPreviewStore();
    const existingIdx = store.votes.findIndex(
      (v) => v.proposalId === params.proposalId && v.memberId === params.member.id
    );
    vote = {
      id: existingIdx >= 0 ? store.votes[existingIdx]!.id : randomUUID(),
      proposalId: params.proposalId,
      memberId: params.member.id,
      walletAddress: params.member.walletAddress,
      memberRole: params.member.role,
      displayName: params.member.displayName,
      decision: params.decision,
      approvedAmountUsd: params.approvedAmountUsd ?? null,
      comment: params.comment,
      walletSignature: params.walletSignature,
      createdAt: now,
    };
    if (existingIdx >= 0) {
      store.votes[existingIdx] = vote;
    } else {
      store.votes.push(vote);
    }
  } else {
    const { data, error } = await client
      .from("votes")
      .upsert(
        {
          proposal_id: params.proposalId,
          member_id: params.member.id,
          decision: params.decision,
          approved_amount_usd: params.approvedAmountUsd ?? null,
          comment: params.comment,
          wallet_signature: params.walletSignature,
        },
        { onConflict: "proposal_id,member_id" }
      )
      .select("*")
      .single<VoteDbRow>();

    if (error || !data) {
      throw new Error(`Failed to persist vote: ${error?.message ?? "unknown error"}`);
    }
    vote = {
      id: data.id,
      proposalId: data.proposal_id,
      memberId: data.member_id,
      walletAddress: params.member.walletAddress,
      memberRole: params.member.role,
      displayName: params.member.displayName,
      decision: data.decision,
      approvedAmountUsd: data.approved_amount_usd === null ? null : Number(data.approved_amount_usd),
      comment: data.comment,
      walletSignature: data.wallet_signature,
      createdAt: data.created_at,
    };
  }

  const activeVotingMemberIds = new Set(
    params.members
      .filter((m) => m.isActive && (m.role === "chair" || m.role === "signer"))
      .map((m) => m.id)
  );
  const allVotes = await listVotesForProposal(params.proposalId, params.members);
  const approveVotes = allVotes.filter(
    (v) => v.decision === "approve" && activeVotingMemberIds.has(v.memberId)
  );
  const collectedApprovals = approveVotes.length;

  await appendAuditEvent({
    committeeId: params.committeeId,
    proposalId: params.proposalId,
    eventType: "HUMAN_VOTE_CAST",
    actor: params.member.walletAddress,
    eventData: {
      memberRole: params.member.role,
      decision: params.decision,
      approvedAmountUsd: params.approvedAmountUsd ?? null,
      comment: params.comment,
    },
  });

  let nextStatus: "awaiting_approval" | "approved" | "rejected" | "needs_more_data" =
    "awaiting_approval";
  let reqStatus: ApprovalRequestRecord["status"] = "pending";

  if (params.decision === "reject") {
    nextStatus = "rejected";
    reqStatus = "rejected";
  } else if (params.decision === "request_research") {
    nextStatus = "needs_more_data";
    reqStatus = "superseded";
  } else if (collectedApprovals >= params.requiredSigners) {
    nextStatus = "approved";
    reqStatus = "approved";
  }

  if (!configured || !client) {
    const store = getPreviewStore();
    const req = store.approvalRequests.find(
      (r) => r.proposalId === params.proposalId && r.status === "pending"
    );
    if (req) {
      req.collectedSigners = collectedApprovals;
      req.status = reqStatus;
      if (reqStatus !== "pending") req.resolvedAt = now;
    }
  } else {
    const patch: Record<string, unknown> = {
      collected_signers: collectedApprovals,
      required_signers: params.requiredSigners,
      status: reqStatus,
    };
    if (reqStatus !== "pending") patch.resolved_at = now;
    const { error: reqUpdErr } = await client
      .from("approval_requests")
      .update(patch)
      .eq("proposal_id", params.proposalId)
      .eq("status", "pending");

    if (reqUpdErr) {
      throw new Error(`Failed to update approval request quorum: ${reqUpdErr.message}`);
    }
  }

  if (params.decision === "request_research") {
    await clearVotesForProposal(params.proposalId);
  }

  if (nextStatus !== "awaiting_approval" || params.approvedAmountUsd !== undefined) {
    await updateProposalStatus({
      proposalId: params.proposalId,
      toStatus: nextStatus,
      changedBy: params.member.walletAddress,
      proposedAmountUsd: params.approvedAmountUsd,
      reason:
        nextStatus === "approved"
          ? `Approved with ${collectedApprovals}/${params.requiredSigners} signer approvals.`
          : nextStatus === "rejected"
            ? `Rejected by ${params.member.displayName}: ${params.comment}`
            : nextStatus === "needs_more_data"
              ? `Requested additional research: ${params.comment}`
              : `Recorded approval (${collectedApprovals}/${params.requiredSigners}); awaiting remaining signer.`,
    });
  }

  return {
    vote,
    collectedApprovals,
    requiredSigners: params.requiredSigners,
    proposalStatus: nextStatus,
  };
}

export async function getDailySpentUsd(
  committeeId: string,
  excludeTransactionId?: string
): Promise<number> {
  const utcDayStart = new Date();
  utcDayStart.setUTCHours(0, 0, 0, 0);
  const cutoffIso = utcDayStart.toISOString();

  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    return store.transactions
      .filter((tx) => tx.committeeId === committeeId && tx.id !== excludeTransactionId)
      .filter((tx) => ["pending_signatures", "submitted", "confirmed"].includes(tx.status))
      .filter((tx) => tx.createdAt >= cutoffIso)
      .reduce((sum, tx) => sum + tx.amountUsd, 0);
  }

  let query = client
    .from("transactions")
    .select("amount_usd")
    .eq("committee_id", committeeId)
    .in("status", ["pending_signatures", "submitted", "confirmed"])
    .gte("created_at", cutoffIso);
  if (excludeTransactionId) query = query.neq("id", excludeTransactionId);
  const { data, error } = await query.returns<{ amount_usd: number | string }[]>();

  if (error) throw new Error(`Failed to compute daily spent USD: ${error.message}`);
  return (data ?? []).reduce((sum, row) => sum + Number(row.amount_usd), 0);
}

export async function createPreparedTransaction(params: {
  proposalId: string;
  committeeId: string;
  executionMode: TransactionSummary["executionMode"];
  routeId: string;
  squadsTransactionIndex?: number | null;
  squadsProposalPda?: string | null;
  squadsTxStatus?: string | null;
  inputMint: string;
  outputMint: string;
  amountUsd: number;
  inputAmountRaw: string;
  expectedOutputRaw: string;
  quotePriceUsd: number;
  marketRefPriceUsd: number;
  expectedSlippageBps: number;
  quoteFetchedAt: string;
  idempotencyKey: string;
  quoteHash?: string | null;
  preparedTxBase64?: string | null;
  preparedMessageSha256?: string | null;
  actor: string;
}): Promise<TransactionSummary> {
  const { configured, client } = getSupabaseServerClient();
  const activeStatuses = ["prepared", "pending_signatures", "submitted", "confirmed"];

  let created: TransactionSummary;

  if (!configured || !client) {
    const store = getPreviewStore();
    const conflict = store.transactions.find(
      (tx) =>
        (tx.proposalId === params.proposalId && activeStatuses.includes(tx.status)) ||
        tx.idempotencyKey === params.idempotencyKey
    );
    if (conflict) {
      throw new DuplicateExecutionError(
        `Active or duplicate transaction already exists for proposal ${params.proposalId} (tx ${conflict.id}, status=${conflict.status}).`
      );
    }

    created = {
      id: randomUUID(),
      proposalId: params.proposalId,
      committeeId: params.committeeId,
      executionMode: params.executionMode,
      routeId: params.routeId,
      squadsTransactionIndex: params.squadsTransactionIndex ?? null,
      squadsProposalPda: params.squadsProposalPda ?? null,
      squadsTxStatus: params.squadsTxStatus ?? null,
      transactionSignature: null,
      inputMint: params.inputMint,
      outputMint: params.outputMint,
      amountUsd: params.amountUsd,
      inputAmountRaw: params.inputAmountRaw,
      expectedOutputRaw: params.expectedOutputRaw,
      quotePriceUsd: params.quotePriceUsd,
      marketRefPriceUsd: params.marketRefPriceUsd,
      expectedSlippageBps: params.expectedSlippageBps,
      quoteFetchedAt: params.quoteFetchedAt,
      idempotencyKey: params.idempotencyKey,
      status: params.executionMode === "squads_multisig" ? "pending_signatures" : "prepared",
      simulationStatus: "not_simulated",
      simulationLogs: [],
      simulationUnitsConsumed: null,
      simulationError: null,
      simulatedAt: null,
      explorerUrl: null,
      quoteHash: params.quoteHash ?? null,
      preparedTxBase64: params.preparedTxBase64 ?? null,
      preparedMessageSha256: params.preparedMessageSha256 ?? null,
      errorMessage: null,
      createdAt: new Date().toISOString(),
      confirmedAt: null,
    };
    store.transactions.unshift(created);
  } else {
    const { data, error } = await client
      .from("transactions")
      .insert({
        proposal_id: params.proposalId,
        committee_id: params.committeeId,
        execution_mode: params.executionMode,
        route_id: params.routeId,
        squads_transaction_index: params.squadsTransactionIndex ?? null,
        squads_proposal_pda: params.squadsProposalPda ?? null,
        squads_tx_status: params.squadsTxStatus ?? null,
        input_mint: params.inputMint,
        output_mint: params.outputMint,
        amount_usd: params.amountUsd,
        input_amount_raw: params.inputAmountRaw,
        expected_output_raw: params.expectedOutputRaw,
        quote_price_usd: params.quotePriceUsd,
        market_ref_price_usd: params.marketRefPriceUsd,
        expected_slippage_bps: params.expectedSlippageBps,
        quote_fetched_at: params.quoteFetchedAt,
        idempotency_key: params.idempotencyKey,
        quote_hash: params.quoteHash ?? null,
        prepared_tx_base64: params.preparedTxBase64 ?? null,
        prepared_message_sha256: params.preparedMessageSha256 ?? null,
        status: params.executionMode === "squads_multisig" ? "pending_signatures" : "prepared",
        simulation_status: "not_simulated",
      })
      .select("*")
      .single<TransactionDbRow>();

    if (error?.code === "23505") {
      throw new DuplicateExecutionError(
        `Proposal ${params.proposalId} already has an active or confirmed transaction record.`
      );
    }
    if (error || !data) {
      throw new Error(`Failed to insert prepared transaction: ${error?.message ?? "unknown error"}`);
    }
    created = mapTxRow(data);
  }

  await appendAuditEvent({
    committeeId: params.committeeId,
    proposalId: params.proposalId,
    eventType: "TX_PREPARED",
    actor: params.actor,
    eventData: {
      transactionId: created.id,
      executionMode: created.executionMode,
      routeId: created.routeId,
      amountUsd: created.amountUsd,
      expectedSlippageBps: created.expectedSlippageBps,
      squadsProposalPda: created.squadsProposalPda,
    },
  });

  return created;
}

export async function updateTransactionSimulation(params: {
  transactionId: string;
  committeeId: string;
  proposalId: string;
  passed: boolean;
  logs: string[];
  unitsConsumed: number | null;
  errorMessage: string | null;
  actor: string;
}): Promise<TransactionSummary> {
  const now = new Date().toISOString();
  const simStatus = params.passed ? "passed" : "failed";
  const { configured, client } = getSupabaseServerClient();

  let updated: TransactionSummary;
  if (!configured || !client) {
    const store = getPreviewStore();
    const tx = store.transactions.find((t) => t.id === params.transactionId);
    if (!tx) throw new Error(`Transaction ${params.transactionId} not found`);
    tx.simulationStatus = simStatus;
    tx.simulationLogs = params.logs;
    tx.simulationUnitsConsumed = params.unitsConsumed;
    tx.simulationError = params.errorMessage;
    tx.simulatedAt = now;
    updated = tx;
  } else {
    const { data, error } = await client
      .from("transactions")
      .update({
        simulation_status: simStatus,
        simulation_logs: params.logs,
        simulation_units_consumed: params.unitsConsumed,
        simulation_error: params.errorMessage,
        simulated_at: now,
      })
      .eq("id", params.transactionId)
      .select("*")
      .single<TransactionDbRow>();

    if (error || !data) {
      throw new Error(`Failed to persist tx simulation: ${error?.message ?? "unknown error"}`);
    }
    updated = mapTxRow(data);
  }

  await appendAuditEvent({
    committeeId: params.committeeId,
    proposalId: params.proposalId,
    eventType: params.passed ? "TX_SIMULATED_OK" : "TX_SIMULATION_FAILED",
    actor: params.actor,
    eventData: {
      transactionId: params.transactionId,
      unitsConsumed: params.unitsConsumed,
      errorMessage: params.errorMessage,
    },
  });

  return updated;
}

export async function claimTransactionForSubmission(
  transactionId: string
): Promise<TransactionSummary> {
  const { configured, client } = getSupabaseServerClient();
  const allowed = ["prepared", "pending_signatures"];

  if (!configured || !client) {
    const store = getPreviewStore();
    const tx = store.transactions.find((t) => t.id === transactionId);
    if (!tx) throw new Error(`Transaction ${transactionId} not found`);
    if (!allowed.includes(tx.status)) {
      throw new DuplicateExecutionError(
        `Transaction ${transactionId} cannot be submitted in status "${tx.status}".`
      );
    }
    tx.status = "submitted";
    return tx;
  }

  const { data, error } = await client
    .from("transactions")
    .update({ status: "submitted" })
    .eq("id", transactionId)
    .in("status", allowed)
    .select("*")
    .returns<TransactionDbRow[]>();

  if (error) throw new Error(`Failed to claim transaction for submission: ${error.message}`);
  const row = data?.[0];
  if (!row) {
    throw new DuplicateExecutionError(
      `Transaction ${transactionId} already submitted, confirmed, or invalid.`
    );
  }
  return mapTxRow(row);
}

/**
 * Swaps the payload of an open multisig transaction for the next member's step
 * (2-of-2 Squads: proposal approved by the first member, awaiting the second).
 * Resets simulation so the new bytes must be simulated again before execution.
 */
export async function replacePreparedTransactionPayload(params: {
  transactionId: string;
  preparedTxBase64: string | null;
  preparedMessageSha256: string | null;
  squadsTxStatus: string;
}): Promise<TransactionSummary> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    const tx = store.transactions.find((t) => t.id === params.transactionId);
    if (!tx) throw new Error(`Transaction ${params.transactionId} not found`);
    tx.status = "pending_signatures";
    tx.preparedTxBase64 = params.preparedTxBase64;
    tx.preparedMessageSha256 = params.preparedMessageSha256;
    tx.squadsTxStatus = params.squadsTxStatus;
    tx.simulationStatus = "not_simulated";
    tx.simulationLogs = [];
    tx.simulationUnitsConsumed = null;
    tx.simulationError = null;
    tx.simulatedAt = null;
    return tx;
  }
  const { data, error } = await client
    .from("transactions")
    .update({
      status: "pending_signatures",
      prepared_tx_base64: params.preparedTxBase64,
      prepared_message_sha256: params.preparedMessageSha256,
      squads_tx_status: params.squadsTxStatus,
      simulation_status: "not_simulated",
      simulation_logs: [],
      simulation_units_consumed: null,
      simulation_error: null,
      simulated_at: null,
    })
    .eq("id", params.transactionId)
    .select("*")
    .single<TransactionDbRow>();
  if (error || !data) {
    throw new Error(`Failed to update transaction payload: ${error?.message ?? "unknown error"}`);
  }
  return mapTxRow(data);
}

export async function markTransactionBroadcast(
  transactionId: string,
  signature: string,
  explorerUrl: string
): Promise<void> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    const store = getPreviewStore();
    const tx = store.transactions.find((t) => t.id === transactionId);
    if (tx) {
      tx.transactionSignature = signature;
      tx.explorerUrl = explorerUrl;
    }
    return;
  }

  const { error } = await client
    .from("transactions")
    .update({
      transaction_signature: signature,
      explorer_url: explorerUrl,
    })
    .eq("id", transactionId);

  if (error) {
    throw new Error(`Failed to record broadcast signature: ${error.message}`);
  }
}

export async function finalizeTransactionResult(params: {
  transactionId: string;
  committeeId: string;
  proposalId: string;
  status: "confirmed" | "failed";
  signature: string | null;
  explorerUrl: string | null;
  errorMessage: string | null;
  squadsTxStatus?: string | null;
  actor: string;
}): Promise<TransactionSummary> {
  const now = new Date().toISOString();
  const { configured, client } = getSupabaseServerClient();
  let updated: TransactionSummary;

  if (!configured || !client) {
    const store = getPreviewStore();
    const tx = store.transactions.find((t) => t.id === params.transactionId);
    if (!tx) throw new Error(`Transaction ${params.transactionId} not found`);
    tx.status = params.status;
    tx.transactionSignature = params.signature;
    tx.explorerUrl = params.explorerUrl;
    tx.errorMessage = params.errorMessage;
    if (params.squadsTxStatus !== undefined) tx.squadsTxStatus = params.squadsTxStatus;
    if (params.status === "confirmed") tx.confirmedAt = now;
    updated = tx;
  } else {
    const { data, error } = await client
      .from("transactions")
      .update({
        status: params.status,
        transaction_signature: params.signature,
        explorer_url: params.explorerUrl,
        error_message: params.errorMessage,
        ...(params.squadsTxStatus !== undefined ? { squads_tx_status: params.squadsTxStatus } : {}),
        ...(params.status === "confirmed" ? { confirmed_at: now } : {}),
      })
      .eq("id", params.transactionId)
      .select("*")
      .single<TransactionDbRow>();

    if (error || !data) {
      throw new Error(`Failed to finalize transaction: ${error?.message ?? "unknown error"}`);
    }
    updated = mapTxRow(data);
  }

  await appendAuditEvent({
    committeeId: params.committeeId,
    proposalId: params.proposalId,
    eventType: params.status === "confirmed" ? "TX_CONFIRMED" : "TX_FAILED",
    actor: params.actor,
    eventData: {
      transactionId: params.transactionId,
      signature: params.signature,
      explorerUrl: params.explorerUrl,
      errorMessage: params.errorMessage,
    },
  });

  return updated;
}

export async function listTransactions(params: {
  committeeId: string;
  proposalId?: string;
  limit?: number;
}): Promise<TransactionSummary[]> {
  const limit = params.limit ?? 50;
  const { configured, client } = getSupabaseServerClient();

  if (!configured || !client) {
    const store = getPreviewStore();
    return store.transactions
      .filter((t) => t.committeeId === params.committeeId)
      .filter((t) => (params.proposalId ? t.proposalId === params.proposalId : true))
      .slice(0, limit);
  }

  let query = client
    .from("transactions")
    .select("*")
    .eq("committee_id", params.committeeId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (params.proposalId) query = query.eq("proposal_id", params.proposalId);
  const { data, error } = await query.returns<TransactionDbRow[]>();
  if (error) throw new Error(`Failed to list transactions: ${error.message}`);
  return (data ?? []).map(mapTxRow);
}

export async function getTransactionById(transactionId: string): Promise<TransactionSummary | null> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    return getPreviewStore().transactions.find((t) => t.id === transactionId) ?? null;
  }

  const { data, error } = await client
    .from("transactions")
    .select("*")
    .eq("id", transactionId)
    .maybeSingle<TransactionDbRow>();

  if (error) throw new Error(`Failed to load transaction: ${error.message}`);
  return data ? mapTxRow(data) : null;
}
