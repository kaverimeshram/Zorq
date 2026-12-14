-- AI Investment Committee — Initial Supabase / PostgreSQL Schema
-- Network scope: Solana Devnet only

create extension if not exists "pgcrypto";

-- ============================================================================
-- ENUMS
-- ============================================================================

create type member_role as enum ('chair', 'signer', 'observer');

create type proposal_status as enum (
  'discovered',
  'researching',
  'deliberated',
  'blocked_by_risk',
  'awaiting_approval',
  'approved_auto',
  'approved',
  'rejected',
  'tx_prepared',
  'executing',
  'executed',
  'failed'
);

create type autonomy_tier as enum ('small_auto', 'medium_chair', 'large_multisig');

create type agent_kind as enum ('scout', 'analyst', 'risk', 'treasurer');

create type agent_recommendation as enum (
  'propose',
  'investigate',
  'approve',
  'caution',
  'reject',
  'needs_more_research',
  'ready_to_execute',
  'block'
);

create type risk_classification as enum ('low', 'medium', 'high', 'critical');

create type vote_decision as enum ('approve', 'reject', 'request_research');

create type tx_execution_mode as enum ('restricted_auto', 'squads_multisig');

create type tx_status as enum ('prepared', 'pending_signatures', 'submitted', 'confirmed', 'failed');

-- ============================================================================
-- TABLES
-- ============================================================================

create table committees (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  network text not null default 'devnet' check (network = 'devnet'),
  treasury_address text not null,
  multisig_address text not null,
  restricted_executor_address text,
  base_stablecoin_mint text not null,
  created_at timestamptz not null default now()
);

create table members (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  wallet_address text not null,
  display_name text not null,
  role member_role not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (committee_id, wallet_address)
);

create table treasury_policies (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  version integer not null check (version >= 1),
  max_trade_size_usd numeric(18, 2) not null check (max_trade_size_usd > 0),
  max_token_exposure_pct numeric(5, 2) not null check (max_token_exposure_pct > 0 and max_token_exposure_pct <= 100),
  min_stablecoin_reserve_usd numeric(18, 2) not null check (min_stablecoin_reserve_usd >= 0),
  max_slippage_bps integer not null check (max_slippage_bps > 0 and max_slippage_bps <= 2000),
  daily_spending_limit_usd numeric(18, 2) not null check (daily_spending_limit_usd > 0),
  small_auto_limit_usd numeric(18, 2) not null default 25.00 check (small_auto_limit_usd >= 0),
  medium_chair_limit_usd numeric(18, 2) not null default 100.00 check (medium_chair_limit_usd >= small_auto_limit_usd),
  auto_execution_enabled boolean not null default false,
  approved_tokens jsonb not null default '[]'::jsonb,
  approved_routes jsonb not null default '[]'::jsonb,
  autonomy_rules jsonb not null default '{}'::jsonb,
  created_by text not null,
  change_reason text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (committee_id, version)
);

create unique index uq_active_policy_per_committee
  on treasury_policies (committee_id)
  where is_active = true;

create table proposals (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  policy_version_id uuid not null references treasury_policies(id),
  coingecko_id text,
  token_address text not null,
  token_symbol text not null,
  token_name text not null,
  network text not null default 'devnet' check (network = 'devnet'),
  proposed_amount_usd numeric(18, 2) not null check (proposed_amount_usd > 0),
  autonomy_tier autonomy_tier,
  status proposal_status not null default 'discovered',
  discovery_reason text not null,
  discovery_score numeric(5, 2) not null check (discovery_score >= 0 and discovery_score <= 100),
  thread_id text not null unique,
  created_by_agent text not null default 'scout',
  blocked_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_proposals_committee_status on proposals (committee_id, status, created_at desc);

create table evidence_snapshots (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references proposals(id) on delete cascade,
  agent_type agent_kind not null,
  metric_name text not null,
  metric_value numeric,
  metric_unit text not null,
  data_status text not null check (data_status in ('available', 'unavailable', 'stale')),
  source text not null,
  endpoint_ref text not null,
  raw_payload jsonb not null default '{}'::jsonb,
  observed_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index idx_evidence_proposal on evidence_snapshots (proposal_id, created_at);

create table agent_reports (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references proposals(id) on delete cascade,
  agent_type agent_kind not null,
  model_id text not null,
  recommendation agent_recommendation not null,
  confidence numeric(4, 3) not null check (confidence >= 0 and confidence <= 1),
  summary text not null,
  reasoning jsonb not null,
  evidence_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create index idx_agent_reports_proposal on agent_reports (proposal_id, agent_type, created_at desc);

create table risk_assessments (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null unique references proposals(id) on delete cascade,
  agent_report_id uuid not null references agent_reports(id) on delete cascade,
  risk_score numeric(5, 2) not null check (risk_score >= 0 and risk_score <= 100),
  classification risk_classification not null,
  objections jsonb not null default '[]'::jsonb,
  policy_violations jsonb not null default '[]'::jsonb,
  reasons_to_reject jsonb not null default '[]'::jsonb,
  reconsideration_conditions jsonb not null default '[]'::jsonb,
  is_blocking boolean not null,
  created_at timestamptz not null default now()
);

create table votes (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references proposals(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  decision vote_decision not null,
  approved_amount_usd numeric(18, 2) check (approved_amount_usd is null or approved_amount_usd > 0),
  comment text not null default '',
  wallet_signature text not null,
  created_at timestamptz not null default now(),
  unique (proposal_id, member_id)
);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references proposals(id) on delete cascade,
  committee_id uuid not null references committees(id) on delete cascade,
  execution_mode tx_execution_mode not null,
  route_id text not null,
  squads_transaction_index bigint,
  squads_proposal_pda text,
  transaction_signature text unique,
  input_mint text not null,
  output_mint text not null,
  amount_usd numeric(18, 2) not null check (amount_usd > 0),
  input_amount_raw text not null,
  expected_output_raw text not null,
  quote_price_usd numeric(24, 10) not null,
  market_ref_price_usd numeric(24, 10) not null,
  expected_slippage_bps integer not null,
  quote_fetched_at timestamptz not null,
  idempotency_key text not null unique,
  status tx_status not null default 'prepared',
  error_message text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);

create unique index uq_active_tx_per_proposal
  on transactions (proposal_id)
  where status in ('prepared', 'pending_signatures', 'submitted', 'confirmed');

create index idx_transactions_committee on transactions (committee_id, created_at desc);

create table audit_events (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  proposal_id uuid references proposals(id) on delete set null,
  sequence_no bigserial not null,
  event_type text not null,
  actor text not null,
  event_data jsonb not null,
  prev_hash text not null,
  event_hash text not null,
  created_at timestamptz not null default now()
);

create index idx_audit_committee_seq on audit_events (committee_id, sequence_no desc);

-- ============================================================================
-- APPEND-ONLY IMMUTABILITY TRIGGER FOR AUDIT EVENTS
-- ============================================================================

create or replace function prevent_audit_mutation()
returns trigger as $$
begin
  raise exception 'audit_events is append-only: % is forbidden', tg_op;
end;
$$ language plpgsql;

create trigger trg_audit_no_update
  before update on audit_events
  for each row execute function prevent_audit_mutation();

create trigger trg_audit_no_delete
  before delete on audit_events
  for each row execute function prevent_audit_mutation();
