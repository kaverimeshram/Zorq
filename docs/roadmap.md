# AI Investment Committee — Phased Implementation Roadmap

Each milestone is independently testable, verified against deterministic properties, and reviewed by the independent **Judge** before moving to the next phase.

---

## Milestone 1: Foundation & Devnet Treasury Visibility (Phase 1)

**Goal:** Initialize the Next.js + TypeScript + Tailwind app, Supabase schema, Solana Devnet Wallet Adapter, and live Treasury Dashboard.

**Deliverables:**
- Next.js App Router scaffold (`tsconfig.json` with `strict: true`), Tailwind CSS, Vitest test harness.
- Supabase migrations (`0001_init.sql`) and seed script (`seed.sql`) for 1 Devnet committee, Human Chair + Second Signer members, initial `treasury_policies` v1, and test SPL mints.
- Solana Devnet RPC client (`src/lib/solana/connection.ts`) reading real SOL and test USDC balances for the Shared Squads Multisig Vault and Restricted Execution Account.
- 6-page navigation shell (`/`, `/committee`, `/opportunities`, `/proposals/[id]`, `/treasury`, `/audit`) with Devnet network indicator and Phantom/Solflare Wallet Adapter.
- `GET /api/health`, `GET /api/committee`, `GET /api/treasury`.

**Acceptance Criteria:**
- Opening `/` connects a Devnet wallet and displays real Devnet balances, active policy v1, and empty/seeded proposals without console errors.
- `npm run typecheck` and `npm test` pass cleanly.

**Judge Checkpoint 1:**
- Verify strict TypeScript config, zero secrets in client bundle (`NEXT_PUBLIC_*`), and real Devnet RPC balance reads.

---

## Milestone 2: CoinGecko Integration & Multi-Agent Committee (Phase 2 — Complete, Verified `READY FOR MILESTONE 3`)

**Goal:** Implement CoinGecko market data pipeline, LangGraph JS-compatible `StateGraph` workflow, and Scout, Analyst, Risk Agent, and non-executing Treasurer prep with structured JSON validation and persisted evidence.

**Implementation Note:** `@langchain/langgraph` could not be fetched from npm in the network-restricted sandbox (`403 Forbidden`), so `src/lib/agents/state-graph.ts` implements a strongly typed `StateGraph` runtime matching the documented state machine semantics cleanly without external dependency risk. See `.100x/review/milestone-2-findings.md` for Round 1 & Round 2 Judge verification.

**Deliverables:**
- CoinGecko API client (`src/lib/market/coingecko.ts`) with rate-limit/timeout handling, cache TTLs, and explicit `unavailable`/`stale` status modeling.
- Solana RPC token metadata & largest-holders inspector (`src/lib/market/solana-token.ts`).
- Zod schemas (`src/lib/schemas/agents.ts`) and evidence-ID cross-verifier.
- Scout, Analyst, and Risk Agent implementations + `LangGraph` workflow (`src/lib/agents/graph.ts`).
- `POST /api/opportunities/scan`, `POST /api/proposals`, `POST /api/proposals/[id]/deliberate`.
- UI: Opportunities page + Committee Room (`/committee`) highlighting the **Analyst vs Risk Agent disagreement** side-by-side with cited evidence cards.

**Acceptance Criteria:**
- Scanning or seeding an opportunity creates a `discovered` proposal using live CoinGecko data.
- Deliberation executes Analyst and Risk Agent independently, saves `evidence_snapshots` and `agent_reports`, and renders clear disagreement + objections in the Committee Room.
- Simulated CoinGecko outage marks metrics `unavailable` rather than inventing numbers.

**Judge Checkpoint 2:**
- Verify Risk Agent prompt receives raw evidence rather than parroting Analyst, evidence IDs exist in DB, and invalid/missing API responses fail safely.

---

## Milestone 3: Governance, Policy Engine & Squads Integration (Phase 3)

**Goal:** Enforce hybrid autonomy and treasury limits deterministically outside AI prompts, integrate Human Chair voting, and wire Squads v4 multisig proposals on Devnet.

**Deliverables:**
- Pure deterministic **Policy & Autonomy Engine** (`src/lib/policy/engine.ts`, `src/lib/policy/autonomy.ts`) enforcing all 8 required rules:
  1. `max_trade_size_usd`
  2. `max_token_exposure_pct`
  3. `daily_spending_limit_usd`
  4. `min_stablecoin_reserve_usd`
  5. `max_slippage_bps`
  6. `approved_tokens`
  7. `approved_routes`
  8. `autonomy_tier` (`small_auto`, `medium_chair`, `large_multisig`)
- Wallet Ed25519 signature verification middleware for `POST /api/policies` and `POST /api/proposals/[id]/vote`.
- Versioned policy updates (`POST /api/policies`) on `/treasury`.
- Squads v4 (`@sqds/multisig`) Devnet multisig adapter (`src/lib/solana/squads.ts`) creating and inspecting on-chain multisig transactions for Medium and Large proposals.
- Comprehensive unit + property tests (`tests/unit/policy-engine.test.ts`).

**Acceptance Criteria:**
- Policy engine unit tests prove every single rule blocks invalid proposals (and passes valid ones), including edge cases (exact threshold `$25`, `$100`, stale quote, post-trade reserve breach).
- Lowering `max_trade_size_usd` via `/treasury` immediately blocks a previously permitted proposal size.
- Medium/Large proposals cannot transition to `tx_prepared` without verified wallet signatures matching required signers.

**Judge Checkpoint 3:**
- Adversarial review of `policy/engine.ts`, auth middleware, and Squads v4 integration; confirm no path allows AI or frontend state to bypass policy enforcement.

---

## Milestone 4: Treasurer, Quotes & Verifiable Devnet Execution (Phase 4)

**Goal:** Implement Treasurer quote/slippage verification, restricted Devnet small-trade execution (if safely verified), Squads multisig execution, and real Devnet transaction confirmation.

**Deliverables:**
- Treasurer Agent + `ExecutionRouteProvider` (`src/lib/solana/quotes.ts`) supporting `devnet-amm` (when pool exists) and explicitly labeled `devnet-test-escrow` (real Devnet SPL transfer + Memo anchor).
- `POST /api/proposals/[id]/prepare-tx` and `POST /api/proposals/[id]/execute` with DB transaction locks and idempotency keys preventing double execution.
- Restricted Devnet Execution Account (`src/lib/solana/executor.ts`) for Small (`<= $25`) auto-execution, only active when `auto_execution_enabled === true` and funded separately from the Squads multisig vault.
- Proposal Details page (`/proposals/[id]`) showing Treasurer quote vs market reference, slippage bps, required signers, execute button, and Devnet Explorer link.

**Acceptance Criteria:**
- End-to-end execution of an authorized proposal produces a real confirmed Solana Devnet signature verifiable on Solana Explorer.
- Attempting to execute the same proposal twice returns `409 ERR_INVALID_STATE` and submits zero duplicate transactions.
- A stale quote (`> 120s`) or excessive slippage (`> max_slippage_bps`) is blocked before signing.

**Judge Checkpoint 4:**
- Verify real Devnet transaction signature on-chain, duplicate-execution prevention, and strict separation between Shared Multisig Vault and Restricted Execution Account.

---

## Milestone 5: Audit Log, Error Polish & 3-Minute Demo Verification (Phase 5)

**Goal:** Complete the tamper-evident Audit Log UI, failure/empty states, mobile/desktop polish, and verify the exact 11-step Hackathon Demo Story end-to-end.

**Deliverables:**
- Hash-chained Audit Log page (`/audit`) displaying proposal creations, evidence snapshots, agent disagreements, human votes, policy version diffs, and Solana Explorer links, plus chain integrity badge.
- Clear UI error states for CoinGecko rate limits, stale data, policy blocks, and wallet rejection.
- End-to-end verification script / runbook exercising Steps 1–11 of Section 12:
  1. Scout discovers token -> 2. Analyst recommends investigating -> 3. Risk Agent disagrees -> 4. Human reviews disagreement -> 5. Human approves limited investment -> 6. Treasurer prepares tx -> 7. Authorization layer validates policy -> 8. Transaction executes on Devnet -> 9. Dashboard records result -> 10. Human lowers treasury limit -> 11. Similar proposal is now blocked.

**Acceptance Criteria:**
- All 12 items in Section 14 Definition of Done are checked off with reproducible evidence.
- Final `100x` Judge ship test passes with zero critical/major findings.

---

## Core Verification Properties (For `100x verify` & Stage 5)

1. **State:** `proposal.status`, `treasury_policies` (single active version per committee), `transactions.status`, `audit_events` sequence & hash chain.
2. **Transitions:** Only valid state-machine edges occur (`discovered -> researching -> deliberated -> [blocked_by_risk | approved_auto | awaiting_approval] -> [approved | rejected] -> tx_prepared -> executing -> executed`).
3. **Preconditions:** `prepare-tx` requires `status in ('approved', 'approved_auto')`, non-blocking `risk_assessment`, fresh market price (`<= 120s`), and passing Policy Engine evaluation against the **latest** active policy.
4. **Postconditions:** Confirmed Devnet execution records a non-null `transaction_signature`, updates `proposal.status = 'executed'`, and appends a hash-linked `TX_CONFIRMED` audit event.
5. **Invariants:**
   - At most one non-failed `transactions` row per `proposal_id`.
   - `daily_spent + tx.amount_usd <= active_policy.daily_spending_limit_usd`.
   - `post_trade_stablecoin_usd >= active_policy.min_stablecoin_reserve_usd`.
   - No `blocked_by_risk` or `rejected` proposal ever reaches `tx_prepared` or `executed`.
6. **Liveness:** Under reachable CoinGecko + Solana Devnet RPC, any `discovered` proposal reaches either `blocked_by_risk` or `awaiting_approval` / `approved_auto` without hanging indefinitely (enforced via upstream timeouts and bounded retry count `<= 1`).
