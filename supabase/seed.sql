-- Seed data for Solana Devnet MVP committee
-- Replace wallet & Squads vault addresses with your Devnet public keys before live signing.

insert into committees (
  id,
  name,
  network,
  treasury_address,
  multisig_address,
  restricted_executor_address,
  base_stablecoin_mint
) values (
  '11111111-1111-4111-8111-111111111111',
  'Devnet Alpha Committee',
  'devnet',
  '11111111111111111111111111111111',
  '11111111111111111111111111111111',
  null,
  '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'
) on conflict (id) do nothing;

-- Seed Human Chair and Second Signer (replace placeholder Devnet wallet addresses before live signing)
insert into members (
  id,
  committee_id,
  wallet_address,
  display_name,
  role,
  is_active
) values
  (
    '33333333-3333-4333-8333-333333333331',
    '11111111-1111-4111-8111-111111111111',
    'ChairDevnetBootstrap11111111111111111111111',
    'Human Chair (Bootstrap)',
    'chair',
    true
  ),
  (
    '33333333-3333-4333-8333-333333333332',
    '11111111-1111-4111-8111-111111111111',
    'SignerDevnetBootstrap1111111111111111111111',
    'Second Signer (Bootstrap)',
    'signer',
    true
  )
on conflict (committee_id, wallet_address) do nothing;

insert into treasury_policies (
  id,
  committee_id,
  version,
  max_trade_size_usd,
  max_token_exposure_pct,
  min_stablecoin_reserve_usd,
  max_slippage_bps,
  daily_spending_limit_usd,
  small_auto_limit_usd,
  medium_chair_limit_usd,
  auto_execution_enabled,
  approved_tokens,
  approved_routes,
  autonomy_rules,
  created_by,
  change_reason,
  is_active
) values (
  '22222222-2222-4222-8222-222222222222',
  '11111111-1111-4111-8111-111111111111',
  1,
  150.00,
  25.00,
  100.00,
  150,
  300.00,
  25.00,
  100.00,
  false,
  '[{"symbol":"SOL","mint":"So11111111111111111111111111111111111111112","coingeckoId":"solana"},{"symbol":"tUSDC","mint":"4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU","coingeckoId":"usd-coin"}]'::jsonb,
  '["devnet-amm","devnet-test-escrow"]'::jsonb,
  '{"small":{"maxUsd":25,"requiresHuman":false},"medium":{"maxUsd":100,"requiresSigners":1},"large":{"requiresSigners":2}}'::jsonb,
  'ChairDevnetBootstrap11111111111111111111111',
  'Initial Milestone 1 committee policy',
  true
) on conflict (id) do nothing;
