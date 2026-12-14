# Implementation Roadmap

## Milestone 0 — Architecture & Planning (Complete)
- System design, schema, API contracts, agent workflow, and deterministic policy specifications.

## Milestone 1 — Application Foundation & Treasury UI (Complete)
- Next.js 15 App Router, Solana Wallet Adapter (Devnet), Supabase `0001_init.sql`, Health check API, Dashboard & Treasury skeleton.

## Milestone 2 — CoinGecko Integration & Multi-Agent Intelligence Layer (Complete)
- CoinGecko server client (`/search/trending`, `/coins/markets`, `/coins/{id}`, `/market_chart`, `/simple/price`, `/search`).
- Solana Devnet mint & top-5 concentration inspector.
- Scout, Analyst, Risk Agent, Treasurer preparation, `StateGraph` orchestrator, `0002_milestone2_intelligence.sql`.
- `/opportunities`, `/committee`, `/proposals/[id]`.

## Milestone 3 — Deterministic Treasury Policy Engine & Governance (Complete)
- Pure 11-rule deterministic Policy Engine (`src/lib/policy/engine.ts`) & autonomy classifier (`small_auto`, `medium_chair`, `large_multisig`).
- Replay-proof body-bound Ed25519 wallet authentication (`src/lib/auth/wallet-auth.ts`, `route-guard.ts`, `auth_nonces`).
- Human approval queue (`approval_requests`, `votes`), Chair-only versioned policy updates (`create_policy_version_atomic`), and `/governance` UI.

## Milestone 4 — Solana Devnet Simulation & Execution (Complete)
- Devnet-only quote verification (`quotes.ts`: spot-anchored `devnet-test-escrow` + explicit `unavailable` `devnet-amm`).
- Squads v4 Multisig PDA inspector & unsigned governance Memo anchor builder (`squads.ts`).
- Restricted small-auto Devnet executor keypair with vault separation invariant, Devnet preflight `simulateTransaction`, `prepared_message_sha256` execution binding, committee mutex lock, and `/transactions` Explorer UI.

## Milestone 5 — Complete End-to-End Integration & Polish (Complete)
- Complete 8-page Institutional UI (`/`, `/committee`, `/opportunities`, `/proposals/[id]`, `/treasury`, `/governance`, `/transactions`, `/audit`), committee-wide audit hash verification, 44 automated unit/security/E2E tests, and Pro Judge `APPROVED` sign-off.
