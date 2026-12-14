# Database Schema & Migrations

## Migrations
1. `supabase/migrations/0001_init.sql`: Core `committees`, `members`, `treasury_policies`, `proposals`, `votes`, `transactions`, `audit_events`.
2. `supabase/migrations/0002_milestone2_intelligence.sql`: `opportunities`, `evidence_snapshots`, `agent_reports`, `risk_assessments`, `treasurer_proposals`, `agent_executions`, `proposal_status_changes`.
3. `supabase/migrations/0003_milestone3_to_5_complete.sql`:
   - Extends `treasury_policies` with `max_single_trade_pct`, `min_liquidity_usd`, `max_price_age_seconds`, `supported_networks`.
   - Creates `approval_requests` (`required_signers`, `collected_signers`, `policy_decision`, `policy_reasons`, partial unique index `uq_pending_approval_per_proposal`).
   - Extends `transactions` with `simulation_status`, `simulation_logs`, `simulation_units_consumed`, `simulation_error`, `simulated_at`, `explorer_url`, `squads_tx_status`, `quote_hash`, `prepared_tx_base64`, `prepared_message_sha256`.
   - Creates `auth_nonces` (`unique (wallet_address, nonce)`) for replay-proof wallet authentication.
   - Adds PL/pgSQL RPC `create_policy_version_atomic(...)` ensuring atomic version rollover under `pg_advisory_xact_lock`.
   - Enables Supabase Row-Level Security (`alter table ... enable row level security`) across all **16** database tables, restricting access to server-side `SUPABASE_SERVICE_ROLE_KEY`.

## Seed Data (`supabase/seed.sql`)
- Seeds Devnet committee (`11111111-1111-4111-8111-111111111111`), initial policy v1 (`maxTradeSizeUsd: 150`, `smallAutoLimitUsd: 25`, `mediumChairLimitUsd: 100`, `autoExecutionEnabled: false`, `approvedRoutes: ["devnet-test-escrow", "devnet-amm"]`), and bootstrap member rows.
- Alternatively, `BOOTSTRAP_CHAIR_WALLET` environment variable (and guarded first-Chair bootstrap in `POST /api/committee/members` when zero active chairs exist) allows immediate keypair-verified initialization.
