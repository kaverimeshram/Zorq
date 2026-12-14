-- AI Investment Committee — Milestone 2 Intelligence Layer Migration
-- Adds discovered opportunities, treasurer proposals, agent execution records,
-- proposal status transitions, and optional opportunity evidence linkage.
-- Preserves all Milestone 1 tables, triggers, and seeded rows.

-- 1. Support explicit Risk Agent REQUEST_MORE_DATA workflow transition & persisted decision
alter type proposal_status add value if not exists 'needs_more_data';

alter table risk_assessments
  add column if not exists decision text not null default 'REQUEST_MORE_DATA'
  check (decision in ('ACCEPT', 'REJECT', 'REQUEST_MORE_DATA'));

-- 2. Discovered market opportunities (CoinGecko Scout feed)
create table if not exists opportunities (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  coingecko_id text not null,
  token_address text,
  token_symbol text not null,
  token_name text not null,
  network text not null default 'devnet' check (network = 'devnet'),
  signal_type text not null,
  discovery_score numeric(5, 2) not null check (discovery_score >= 0 and discovery_score <= 100),
  discovery_reason text not null,
  suggested_amount_usd numeric(18, 2) not null check (suggested_amount_usd > 0),
  market_snapshot jsonb not null default '{}'::jsonb,
  data_status text not null check (data_status in ('available', 'unavailable', 'stale')),
  source text not null default 'coingecko',
  endpoint_ref text not null,
  observed_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_opportunities_committee_created
  on opportunities (committee_id, created_at desc);

create index if not exists idx_opportunities_coingecko_id
  on opportunities (committee_id, coingecko_id, observed_at desc);

-- 3. Link proposals to origin opportunity when promoted from Scout
alter table proposals
  add column if not exists opportunity_id uuid references opportunities(id) on delete set null;

create index if not exists idx_proposals_opportunity_id
  on proposals (opportunity_id)
  where opportunity_id is not null;

-- 4. Allow evidence snapshots to attach to a proposal, an opportunity, or both
alter table evidence_snapshots
  alter column proposal_id drop not null;

alter table evidence_snapshots
  add column if not exists opportunity_id uuid references opportunities(id) on delete cascade;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'chk_evidence_target'
      and conrelid = 'evidence_snapshots'::regclass
  ) then
    alter table evidence_snapshots
      add constraint chk_evidence_target
      check (proposal_id is not null or opportunity_id is not null);
  end if;
end $$;

create index if not exists idx_evidence_opportunity
  on evidence_snapshots (opportunity_id, created_at)
  where opportunity_id is not null;

-- 5. Treasurer structured allocation & execution-prep proposals (Milestone 2 non-executing)
create table if not exists treasurer_proposals (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null unique references proposals(id) on delete cascade,
  committee_id uuid not null references committees(id) on delete cascade,
  agent_report_id uuid not null references agent_reports(id) on delete cascade,
  proposed_allocation_usd numeric(18, 2) not null check (proposed_allocation_usd > 0),
  estimated_trade_size_usd numeric(18, 2) not null check (estimated_trade_size_usd > 0),
  estimated_token_quantity numeric(28, 10),
  market_price_usd numeric(24, 10),
  market_price_observed_at timestamptz,
  swap_quote_status text not null check (swap_quote_status in ('available', 'unavailable', 'stale')),
  quote_source text not null,
  route_id text not null,
  estimated_slippage_bps integer,
  execution_assumptions jsonb not null default '[]'::jsonb,
  validation_checks jsonb not null default '[]'::jsonb,
  is_blocked boolean not null default false,
  blocking_reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_treasurer_proposals_committee
  on treasurer_proposals (committee_id, created_at desc);

-- 6. Agent execution trace & failure persistence
create table if not exists agent_executions (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references committees(id) on delete cascade,
  proposal_id uuid not null references proposals(id) on delete cascade,
  thread_id text not null,
  agent_type text not null check (agent_type in ('scout', 'analyst', 'risk', 'treasurer', 'policy_gate')),
  step_order integer not null check (step_order >= 0),
  attempt integer not null default 1 check (attempt >= 1),
  status text not null check (status in ('running', 'completed', 'failed', 'skipped', 'interrupted')),
  model_id text not null,
  input_summary jsonb not null default '{}'::jsonb,
  output_summary jsonb,
  error_message text,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_agent_executions_proposal
  on agent_executions (proposal_id, step_order asc, started_at asc);

create index if not exists idx_agent_executions_thread
  on agent_executions (thread_id, step_order asc);

-- 7. Immutable proposal status transition log
create table if not exists proposal_status_changes (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references proposals(id) on delete cascade,
  from_status proposal_status,
  to_status proposal_status not null,
  changed_by text not null,
  reason text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_proposal_status_changes_proposal
  on proposal_status_changes (proposal_id, created_at asc);

-- 8. Prevent audit chain forks under concurrent appends
create unique index if not exists uq_audit_prev_hash_per_committee
  on audit_events (committee_id, prev_hash);
