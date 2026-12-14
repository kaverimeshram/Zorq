import { parseServerEnv } from "@/lib/config/env";
import { getPreviewStore } from "@/lib/db/preview-store";
import { getSupabaseServerClient } from "@/lib/db/supabase";
import type {
  Committee,
  CommitteeOverview,
  Member,
  ProposalSummary,
  TransactionSummary,
  TreasuryPolicy,
} from "@/types/domain";

function buildFallbackOverview(
  dataSource: "unconfigured_preview" | "unseeded_db"
): CommitteeOverview {
  const env = parseServerEnv();
  const now = new Date().toISOString();

  const committee: Committee = {
    id: "11111111-1111-4111-8111-111111111111",
    name: env.committeeName,
    network: "devnet",
    treasuryAddress: env.treasuryVaultAddress ?? "Unconfigured (set NEXT_PUBLIC_TREASURY_VAULT_ADDRESS)",
    multisigAddress: env.multisigAddress ?? "Unconfigured (set NEXT_PUBLIC_MULTISIG_ADDRESS)",
    restrictedExecutorAddress: env.restrictedExecutorAddress,
    baseStablecoinMint: env.testStablecoinMint,
    createdAt: now,
  };

  const activePolicy: TreasuryPolicy = {
    id: "22222222-2222-4222-8222-222222222222",
    committeeId: committee.id,
    version: 1,
    maxTradeSizeUsd: 150,
    maxSingleTradePct: 20,
    maxTokenExposurePct: 25,
    minStablecoinReserveUsd: 100,
    minLiquidityUsd: 0,
    maxSlippageBps: 150,
    maxPriceAgeSeconds: 120,
    dailySpendingLimitUsd: 300,
    smallAutoLimitUsd: 25,
    mediumChairLimitUsd: 100,
    autoExecutionEnabled: false,
    approvedTokens: [
      {
        symbol: "SOL",
        mint: "So11111111111111111111111111111111111111112",
        coingeckoId: "solana",
      },
      {
        symbol: "tUSDC",
        mint: env.testStablecoinMint,
        coingeckoId: "usd-coin",
      },
    ],
    approvedRoutes: ["devnet-test-escrow", "devnet-amm"],
    supportedNetworks: ["devnet"],
    createdBy: "BootstrapPolicyTemplate",
    changeReason: "Initial Milestone 1 policy template (Supabase not configured yet)",
    isActive: true,
    createdAt: now,
  };

  const store = dataSource === "unconfigured_preview" ? getPreviewStore() : null;
  const effectiveCommittee = store?.committeeOverride ?? committee;
  const effectivePolicy =
    store && store.policies.length > 0
      ? store.policies.find((p) => p.isActive) ?? store.policies[0] ?? activePolicy
      : activePolicy;
  const effectiveMembers = store
    ? (() => {
        const list = [...store.members];
        if (
          env.bootstrapChairWallet &&
          !list.some((m) => m.walletAddress === env.bootstrapChairWallet)
        ) {
          list.unshift({
            id: "33333333-3333-4333-8333-333333333339",
            committeeId: effectiveCommittee.id,
            walletAddress: env.bootstrapChairWallet,
            displayName: "Chair (Env Bootstrap)",
            role: "chair" as const,
            isActive: true,
            createdAt: now,
          });
        }
        return list;
      })()
    : [];
  const previewProposals = store
    ? store.proposals
        .filter((p) => p.committeeId === effectiveCommittee.id)
        .slice(0, 10)
        .map((p): ProposalSummary => ({
          id: p.id,
          committeeId: p.committeeId,
          opportunityId: p.opportunityId,
          coingeckoId: p.coingeckoId,
          tokenSymbol: p.tokenSymbol,
          tokenName: p.tokenName,
          tokenAddress: p.tokenAddress,
          proposedAmountUsd: p.proposedAmountUsd,
          status: p.status,
          autonomyTier: p.autonomyTier,
          discoveryScore: p.discoveryScore,
          discoveryReason: p.discoveryReason,
          createdAt: p.createdAt,
        }))
    : [];

  const previewTransactions = store
    ? store.transactions.filter((tx) => tx.committeeId === effectiveCommittee.id).slice(0, 10)
    : [];

  const activeProposalsCount = store
    ? store.proposals.filter(
        (p) =>
          p.committeeId === effectiveCommittee.id &&
          !["executed", "rejected", "blocked_by_risk", "failed"].includes(p.status)
      ).length
    : 0;

  const pendingApprovalsCount = store
    ? store.proposals.filter(
        (p) => p.committeeId === effectiveCommittee.id && p.status === "awaiting_approval"
      ).length
    : 0;

  const utcDayStart = new Date();
  utcDayStart.setUTCHours(0, 0, 0, 0);
  const executedTodayUsd = store
    ? store.transactions
        .filter((tx) => tx.committeeId === effectiveCommittee.id)
        .filter((tx) => ["pending_signatures", "submitted", "confirmed"].includes(tx.status))
        .filter((tx) => tx.createdAt >= utcDayStart.toISOString())
        .reduce((sum, tx) => sum + tx.amountUsd, 0)
    : 0;

  return {
    dataSource,
    committee: effectiveCommittee,
    members: effectiveMembers,
    activePolicy: effectivePolicy,
    stats: {
      activeProposals: activeProposalsCount,
      pendingApprovals: pendingApprovalsCount,
      executedTodayUsd,
    },
    recentProposals: previewProposals,
    recentTransactions: previewTransactions,
  };
}

interface CommitteeRow {
  id: string;
  name: string;
  network: "devnet";
  treasury_address: string;
  multisig_address: string;
  restricted_executor_address: string | null;
  base_stablecoin_mint: string;
  created_at: string;
}

interface MemberRow {
  id: string;
  committee_id: string;
  wallet_address: string;
  display_name: string;
  role: Member["role"];
  is_active: boolean;
  created_at: string;
}

interface PolicyRow {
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
  approved_tokens: TreasuryPolicy["approvedTokens"];
  approved_routes: string[];
  supported_networks?: string[];
  created_by: string;
  change_reason: string;
  is_active: boolean;
  created_at: string;
}

interface ProposalRow {
  id: string;
  token_symbol: string;
  token_name: string;
  token_address: string;
  proposed_amount_usd: number | string;
  status: ProposalSummary["status"];
  autonomy_tier: ProposalSummary["autonomyTier"];
  discovery_score: number | string;
  created_at: string;
}

interface TransactionRow {
  id: string;
  proposal_id: string;
  execution_mode: TransactionSummary["executionMode"];
  route_id: string;
  transaction_signature: string | null;
  amount_usd: number | string;
  status: TransactionSummary["status"];
  created_at: string;
}

export async function getCommitteeOverview(): Promise<CommitteeOverview> {
  const { configured, client } = getSupabaseServerClient();
  if (!configured || !client) {
    return buildFallbackOverview("unconfigured_preview");
  }

  const { data: committeeData, error: committeeErr } = await client
    .from("committees")
    .select("*")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle<CommitteeRow>();

  if (committeeErr) {
    throw new Error(`Supabase committee query failed: ${committeeErr.message}`);
  }
  if (!committeeData) {
    return buildFallbackOverview("unseeded_db");
  }

  const utcDayStart = new Date();
  utcDayStart.setUTCHours(0, 0, 0, 0);

  const [
    membersRes,
    policyRes,
    proposalsRes,
    transactionsRes,
    activeCountRes,
    pendingCountRes,
    todaySpendRes,
  ] = await Promise.all([
    client
      .from("members")
      .select("*")
      .eq("committee_id", committeeData.id)
      .eq("is_active", true)
      .returns<MemberRow[]>(),
    client
      .from("treasury_policies")
      .select("*")
      .eq("committee_id", committeeData.id)
      .eq("is_active", true)
      .maybeSingle<PolicyRow>(),
    client
      .from("proposals")
      .select("id, token_symbol, token_name, token_address, proposed_amount_usd, status, autonomy_tier, discovery_score, created_at")
      .eq("committee_id", committeeData.id)
      .order("created_at", { ascending: false })
      .limit(10)
      .returns<ProposalRow[]>(),
    client
      .from("transactions")
      .select("id, proposal_id, execution_mode, route_id, transaction_signature, amount_usd, status, created_at")
      .eq("committee_id", committeeData.id)
      .order("created_at", { ascending: false })
      .limit(10)
      .returns<TransactionRow[]>(),
    client
      .from("proposals")
      .select("id", { count: "exact", head: true })
      .eq("committee_id", committeeData.id)
      .not("status", "in", '("executed","rejected","blocked_by_risk","failed")'),
    client
      .from("proposals")
      .select("id", { count: "exact", head: true })
      .eq("committee_id", committeeData.id)
      .eq("status", "awaiting_approval"),
    client
      .from("transactions")
      .select("amount_usd")
      .eq("committee_id", committeeData.id)
      .in("status", ["pending_signatures", "submitted", "confirmed"])
      .gte("created_at", utcDayStart.toISOString())
      .returns<{ amount_usd: number | string }[]>(),
  ]);

  if (membersRes.error) throw new Error(`Supabase members query failed: ${membersRes.error.message}`);
  if (policyRes.error) throw new Error(`Supabase policy query failed: ${policyRes.error.message}`);
  if (proposalsRes.error) throw new Error(`Supabase proposals query failed: ${proposalsRes.error.message}`);
  if (transactionsRes.error) throw new Error(`Supabase transactions query failed: ${transactionsRes.error.message}`);
  if (activeCountRes.error) throw new Error(`Supabase active proposals count failed: ${activeCountRes.error.message}`);
  if (pendingCountRes.error) throw new Error(`Supabase pending approvals count failed: ${pendingCountRes.error.message}`);
  if (todaySpendRes.error) throw new Error(`Supabase daily spend query failed: ${todaySpendRes.error.message}`);

  const preview = buildFallbackOverview("unseeded_db");
  const policyRow = policyRes.data;

  const activePolicy: TreasuryPolicy = policyRow
    ? {
        id: policyRow.id,
        committeeId: policyRow.committee_id,
        version: policyRow.version,
        maxTradeSizeUsd: Number(policyRow.max_trade_size_usd),
        maxSingleTradePct: Number(policyRow.max_single_trade_pct ?? 20),
        maxTokenExposurePct: Number(policyRow.max_token_exposure_pct),
        minStablecoinReserveUsd: Number(policyRow.min_stablecoin_reserve_usd),
        minLiquidityUsd: Number(policyRow.min_liquidity_usd ?? 0),
        maxSlippageBps: policyRow.max_slippage_bps,
        maxPriceAgeSeconds: policyRow.max_price_age_seconds ?? 120,
        dailySpendingLimitUsd: Number(policyRow.daily_spending_limit_usd),
        smallAutoLimitUsd: Number(policyRow.small_auto_limit_usd),
        mediumChairLimitUsd: Number(policyRow.medium_chair_limit_usd),
        autoExecutionEnabled: policyRow.auto_execution_enabled,
        approvedTokens: policyRow.approved_tokens ?? [],
        approvedRoutes: policyRow.approved_routes ?? [],
        supportedNetworks: policyRow.supported_networks ?? ["devnet"],
        createdBy: policyRow.created_by,
        changeReason: policyRow.change_reason,
        isActive: policyRow.is_active,
        createdAt: policyRow.created_at,
      }
    : preview.activePolicy;

  const recentProposals: ProposalSummary[] = (proposalsRes.data ?? []).map((p) => ({
    id: p.id,
    tokenSymbol: p.token_symbol,
    tokenName: p.token_name,
    tokenAddress: p.token_address,
    proposedAmountUsd: Number(p.proposed_amount_usd),
    status: p.status,
    autonomyTier: p.autonomy_tier,
    discoveryScore: Number(p.discovery_score),
    createdAt: p.created_at,
  }));

  const recentTransactions: TransactionSummary[] = (transactionsRes.data ?? []).map((tx) => ({
    id: tx.id,
    proposalId: tx.proposal_id,
    executionMode: tx.execution_mode,
    routeId: tx.route_id,
    transactionSignature: tx.transaction_signature,
    amountUsd: Number(tx.amount_usd),
    status: tx.status,
    createdAt: tx.created_at,
  }));

  const executedTodayUsd = (todaySpendRes.data ?? []).reduce(
    (sum, row) => sum + Number(row.amount_usd),
    0
  );

  return {
    dataSource: "supabase",
    committee: {
      id: committeeData.id,
      name: committeeData.name,
      network: committeeData.network,
      treasuryAddress: committeeData.treasury_address,
      multisigAddress: committeeData.multisig_address,
      restrictedExecutorAddress: committeeData.restricted_executor_address,
      baseStablecoinMint: committeeData.base_stablecoin_mint,
      createdAt: committeeData.created_at,
    },
    members: (membersRes.data ?? []).map((m) => ({
      id: m.id,
      committeeId: m.committee_id,
      walletAddress: m.wallet_address,
      displayName: m.display_name,
      role: m.role,
      isActive: m.is_active,
      createdAt: m.created_at,
    })),
    activePolicy,
    stats: {
      activeProposals: activeCountRes.count ?? 0,
      pendingApprovals: pendingCountRes.count ?? 0,
      executedTodayUsd,
    },
    recentProposals,
    recentTransactions,
  };
}
