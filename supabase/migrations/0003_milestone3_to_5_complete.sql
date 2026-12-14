-- AI Investment Committee — Complete Milestone 3–5 Schema, Governance, Simulation & RLS
-- Network scope: Solana Devnet only
-- Preserves all Milestone 1 & 2 tables, data, and triggers.

-- 1. Extend treasury_policies with complete deterministic risk/liquidity/age rules
alter table treasury_policies
  add column if not exists max_single_trade_pct numeric(5, 2) not null default 20.00
    check (max_single_trade_pct > 0 and max_single_trade_pct <= 100),
  add column if not exists min_liquidity_usd numeric(18, 2) not null default 0
    check (min_liquidity_usd >= 0),
  add column if not exists max_price_age_seconds integer not null default 120
    check (max_price_age_seconds > 0 and max_price_age_seconds <= 3600),
  add column if not exists supported_networks jsonb not null default '["devnet"]'::jsonb;

-- 2. Human approval requests table (tracks quorum & tier requirements per proposal)
create table if not exists approval_requests (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  proposal_id uuid not null references proposals(id) on delete cascade,
  policy_version_id uuid not null references treasury_policies(id),
  autonomy_tier autonomy_tier not null,
  required_signers integer not null check (required_signers >= 0 and required_signers <= 10),
  collected_signers integer not null default 0 check (collected_signers >= 0),
  requested_amount_usd numeric(18, 2) not null check (requested_amount_usd > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'superseded')),
  policy_decision text not null
    check (policy_decision in ('ALLOWED', 'REQUIRES_HUMAN_APPROVAL', 'REQUIRES_SECOND_APPROVAL', 'BLOCKED')),
  policy_reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create unique index if not exists uq_pending_approval_per_proposal
  on approval_requests (proposal_id)
  where status = 'pending';

create index if not exists idx_approval_requests_committee_status
  on approval_requests (committee_id, status, created_at desc);

-- 3. Extend transactions with simulation telemetry & Solana Explorer metadata
alter table transactions
  add column if not exists simulation_status text not null default 'not_simulated'
    check (simulation_status in ('not_simulated', 'passed', 'failed')),
  add column if not exists simulation_logs jsonb not null default '[]'::jsonb,
  add column if not exists simulation_units_consumed integer,
  add column if not exists simulation_error text,
  add column if not exists simulated_at timestamptz,
  add column if not exists explorer_url text,
  add column if not exists squads_tx_status text,
  add column if not exists quote_hash text,
  add column if not exists prepared_tx_base64 text,
  add column if not exists prepared_message_sha256 text;

-- 3b. Replay-protection table for single-use signed wallet nonces
create table if not exists auth_nonces (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  nonce text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (wallet_address, nonce)
);

create index if not exists idx_auth_nonces_expires_at
  on auth_nonces (expires_at);

-- 3c. Atomic policy version publisher to guarantee exactly one active policy per committee
create or replace function create_policy_version_atomic(
  p_committee_id uuid,
  p_version integer,
  p_max_trade_size_usd numeric,
  p_max_single_trade_pct numeric,
  p_max_token_exposure_pct numeric,
  p_min_stablecoin_reserve_usd numeric,
  p_min_liquidity_usd numeric,
  p_max_slippage_bps integer,
  p_max_price_age_seconds integer,
  p_daily_spending_limit_usd numeric,
  p_small_auto_limit_usd numeric,
  p_medium_chair_limit_usd numeric,
  p_auto_execution_enabled boolean,
  p_approved_tokens jsonb,
  p_approved_routes jsonb,
  p_supported_networks jsonb,
  p_created_by text,
  p_change_reason text
) returns setof treasury_policies
language plpgsql
security definer
as $$
begin
  perform pg_advisory_xact_lock(hashtext('policy:' || p_committee_id::text));

  update treasury_policies
     set is_active = false
   where committee_id = p_committee_id
     and is_active = true;

  return query
  insert into treasury_policies (
    committee_id,
    version,
    max_trade_size_usd,
    max_single_trade_pct,
    max_token_exposure_pct,
    min_stablecoin_reserve_usd,
    min_liquidity_usd,
    max_slippage_bps,
    max_price_age_seconds,
    daily_spending_limit_usd,
    small_auto_limit_usd,
    medium_chair_limit_usd,
    auto_execution_enabled,
    approved_tokens,
    approved_routes,
    supported_networks,
    created_by,
    change_reason,
    is_active
  ) values (
    p_committee_id,
    p_version,
    p_max_trade_size_usd,
    p_max_single_trade_pct,
    p_max_token_exposure_pct,
    p_min_stablecoin_reserve_usd,
    p_min_liquidity_usd,
    p_max_slippage_bps,
    p_max_price_age_seconds,
    p_daily_spending_limit_usd,
    p_small_auto_limit_usd,
    p_medium_chair_limit_usd,
    p_auto_execution_enabled,
    p_approved_tokens,
    p_approved_routes,
    p_supported_networks,
    p_created_by,
    p_change_reason,
    true
  )
  returning *;
end;
$$;

-- 4. Enable Supabase Row-Level Security across all committee tables.
-- Privileged server routes authenticate with SUPABASE_SERVICE_ROLE_KEY;
-- default policies deny anonymous writes and expose zero sensitive execution state.
alter table auth_nonces enable row level security;
alter table committees enable row level security;
alter table members enable row level security;
alter table treasury_policies enable row level security;
alter table opportunities enable row level security;
alter table proposals enable row level security;
alter table evidence_snapshots enable row level security;
alter table agent_reports enable row level security;
alter table risk_assessments enable row level security;
alter table treasurer_proposals enable row level security;
alter table agent_executions enable row level security;
alter table proposal_status_changes enable row level security;
alter table approval_requests enable row level security;
alter table votes enable row level security;
alter table transactions enable row level security;
alter table audit_events enable row level security;
