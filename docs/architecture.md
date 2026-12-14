# AI Investment Committee — System Architecture & Repository Structure

**Status:** Milestone 2 Implemented (CoinGecko + Multi-Agent Intelligence Layer)  
**Network:** Solana Devnet (`devnet` only; mainnet execution disabled)  
**Primary Market Data:** CoinGecko API  
**Database:** PostgreSQL via Supabase  
**Orchestration:** Node.js + TypeScript + LangGraph-compatible StateGraph (`src/lib/agents/state-graph.ts`, ready for drop-in `@langchain/langgraph` when online npm registry access is available)  
**Frontend:** Next.js (App Router) + React + TypeScript + Tailwind CSS + Solana Wallet Adapter  

---

## 1. Architectural Principles

1. **Separation of Concerns Across Agents:** Scout, Analyst, Risk Agent, and Treasurer are isolated workflow nodes with distinct system prompts, distinct input projections, and strict Zod output schemas. No single agent can both propose and authorize a trade.
2. **Adversarial Deliberation:** The Risk Agent receives raw evidence snapshots and the proposal parameters independently—never merely paraphrasing the Analyst's memo—and is explicitly tasked with finding reasons to reject or constrain the trade.
3. **Policy Enforcement Outside AI & UI:** Treasury rules (max trade size, position exposure, daily spend, min stablecoin reserve, max slippage, approved tokens, approved routes) live in a deterministic TypeScript **Authorization Engine** backed by database state and on-chain Solana/Squads constraints. AI prompts and React components cannot bypass it.
4. **Evidence Grounding & Honest Uncertainty:** Every numerical claim produced by Analyst or Risk Agent must reference a persisted `evidence_snapshots` record (`value`, `unit`, `source`, `endpoint`, `timestamp`). Unavailable data (e.g., missing holder concentration on Devnet/long-tail tokens) is explicitly recorded as `unavailable` rather than invented or treated as safe.
5. **No Fake Blockchain Execution:** Every recorded transaction signature must come from a real confirmed Solana Devnet RPC transaction verifiable on `explorer.solana.com/?cluster=devnet`.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Client["Next.js Web App (Browser)"]
        UI["6 Pages: Dashboard, Committee Room, Opportunities, Proposal Details, Treasury, Audit Log"]
        Wallet["Solana Wallet Adapter (Phantom / Solflare Devnet)"]
    end

    subgraph Server["Next.js Server & Node.js Backend"]
        API["REST Route Handlers (/api/*) + Zod Validation"]
        Auth["Wallet Signature Verification & Committee RBAC"]
        Orch["LangGraph JS Committee Orchestrator"]
        Policy["Deterministic Policy & Authorization Engine"]
        DataSvc["Market & Chain Data Service"]
        ExecSvc["Solana / Squads Transaction Builder & Executor"]
    end

    subgraph Agents["AI Layer (Antigravity / 100x Configured Roles)"]
        Scout["Scout Agent (Discovery)"]
        Analyst["Analyst Agent (Due Diligence)"]
        Risk["Risk Agent (Adversarial Challenger)"]
        Treasurer["Treasurer Agent (Quote & Tx Prep)"]
    end

    subgraph External["External Services & Storage"]
        DB[("Supabase PostgreSQL\n(State + Append-Only Audit Log)")]
        CG["CoinGecko API\n(Primary Market Data)"]
        RPC["Solana Devnet RPC\n(Balances, Mints, Tx Submission)"]
        Squads["Squads v4 Multisig Vault\n+ Restricted Small-Trade Account"]
    end

    UI --> API
    Wallet --> API
    Wallet --> Squads
    API --> Auth --> Policy
    API --> Orch
    Orch --> Scout & Analyst & Risk & Treasurer
    Orch --> DataSvc
    DataSvc --> CG & RPC
    Orch --> Policy
    Policy --> ExecSvc
    ExecSvc --> RPC
    ExecSvc --> Squads
    API & Orch & Policy & ExecSvc --> DB
```

---

## 3. Repository Structure

```text
ai-investment-committee/
├── docs/
│   ├── architecture.md          # System architecture, repo structure, security & Devnet design
│   ├── database-schema.md       # Supabase PostgreSQL DDL, constraints, audit triggers, TS models
│   ├── api-contracts.md         # Route Handler contracts, Zod payloads, auth, idempotency
│   ├── agent-workflow.md        # LangGraph state machine, role prompts, schemas, disagreement flow
│   └── roadmap.md               # Phased milestones, acceptance criteria, properties, judge checks
├── supabase/
│   ├── migrations/              # Versioned SQL migrations (0001_init.sql, 0002_audit_triggers.sql, ...)
│   └── seed.sql                 # Devnet demo committee, initial policy v1, test token registry
├── src/
│   ├── app/                     # Next.js App Router pages & API route handlers
│   │   ├── page.tsx             # / (Dashboard)
│   │   ├── committee/page.tsx   # /committee (Committee Room — primary experience)
│   │   ├── opportunities/page.tsx
│   │   ├── proposals/[id]/page.tsx
│   │   ├── treasury/page.tsx
│   │   ├── audit/page.tsx
│   │   └── api/
│   │       ├── health/route.ts
│   │       ├── committee/route.ts
│   │       ├── policies/route.ts
│   │       ├── opportunities/scan/route.ts
│   │       ├── proposals/route.ts
│   │       ├── proposals/[id]/route.ts
│   │       ├── proposals/[id]/deliberate/route.ts
│   │       ├── proposals/[id]/vote/route.ts
│   │       ├── proposals/[id]/prepare-tx/route.ts
│   │       ├── proposals/[id]/execute/route.ts
│   │       ├── treasury/route.ts
│   │       └── audit/route.ts
│   ├── components/
│   │   ├── layout/              # Sidebar, header, Devnet badge, wallet connect button
│   │   ├── committee/           # Agent cards, Analyst vs Risk disagreement diff view
│   │   ├── proposals/           # Proposal table, evidence viewer, quote breakdown, approval controls
│   │   ├── treasury/            # Vault balances, allocation chart, policy editor
│   │   └── audit/               # Chronological audit timeline, explorer links, policy version diff
│   ├── lib/
│   │   ├── config/              # Env validation (Zod), Devnet constants, 100x model role bindings
│   │   ├── db/                  # Supabase server client, typed query repositories, audit writer
│   │   ├── schemas/             # Shared Zod schemas (agents, API payloads, policies, evidence)
│   │   ├── market/              # CoinGecko client, cache/staleness guard, Solana RPC token inspector
│   │   ├── agents/
│   │   │   ├── llm.ts           # Structured-output model adapter (Antigravity / configured model)
│   │   │   ├── scout.ts         # Scout node
│   │   │   ├── analyst.ts       # Analyst node
│   │   │   ├── risk.ts          # Risk Agent node
│   │   │   ├── treasurer.ts     # Treasurer node
│   │   │   └── graph.ts         # LangGraph JS committee workflow + checkpoints
│   │   ├── policy/
│   │   │   ├── engine.ts        # Deterministic policy evaluator (pure functions, unit-tested)
│   │   │   └── autonomy.ts      # Small / Medium / Large classification & signer rules
│   │   └── solana/
│   │       ├── connection.ts    # Solana Devnet RPC connection + confirmation helpers
│   │       ├── squads.ts        # Squads v4 multisig inspection, proposal & approval tx builders
│   │       ├── executor.ts      # Restricted small-trade execution account (capped Devnet authority)
│   │       └── quotes.ts        # Approved route quote fetcher + market-reference slippage check
│   └── types/                   # Shared TypeScript interfaces derived from DB & Zod schemas
├── tests/
│   ├── unit/
│   │   ├── policy-engine.test.ts
│   │   ├── autonomy.test.ts
│   │   ├── schemas.test.ts
│   │   └── staleness.test.ts
│   ├── integration/
│   │   ├── workflow.test.ts
│   │   └── api-authorization.test.ts
│   └── devnet/
│       └── treasury-flow.test.ts
├── package.json
├── tsconfig.json                # strict: true, noUncheckedIndexedAccess: true
└── vitest.config.ts
```

---

## 4. Hybrid Autonomy & On-Chain Enforcement Architecture

### 4.1 Three-Tier Authorization Model

| Category | Demo USD Threshold | Required Approvals | On-Chain / Enforcement Mechanism |
|---|---:|---|---|
| **Small** | `<= $25` | Automatic (0 human clicks) **iff** Risk Agent does not reject AND all deterministic policy checks pass | **Restricted Devnet Execution Sub-Account** funded with a capped allowance (or Squads v4 `SpendingLimit` capped at `$25` equivalent per tx / daily limit), completely separate from the main Squads Multisig Vault. |
| **Medium** | `> $25` and `<= $100` | Human Chair approval (`1` human signer) | **Squads v4 Multisig Transaction** proposed to the shared treasury and signed/executed by the Human Chair via Wallet Adapter (when Squads threshold is 1 for the operational vault, or Chair + committee policy gate). |
| **Large** | `> $100` | Human Chair + Second Signer (`2` human signers) | **Squads v4 Multisig Transaction** on the shared `2-of-N` Squads vault requiring two distinct Devnet member signatures on-chain before execution is possible. |

### 4.2 Why Two Clearly Distinguished Devnet Vaults / Controls?

A Squads v4 `Multisig` with `threshold = 2` cryptographically prevents any single signer—or any AI backend—from moving main treasury funds without two human signatures. At the same time, Squads v4 `SpendingLimit` rules enforce a per-period token withdrawal cap, **not** full swap slippage or approved-route invariants on-chain.

To satisfy Section 5 honestly and securely:
1. **Shared Multisig Treasury (Squads v4 Vault, threshold = 2):** Holds the bulk of committee Devnet SOL and test USDC. Medium (`<= $100`) and Large (`> $100`) proposals require explicit human signatures on-chain. For Medium trades, either a dedicated Squads `SpendingLimit` (up to $100, callable by the Human Chair wallet) or a `1-of-2` operational Squads vault is used; for Large trades (`> $100`), the `2-of-2` Squads vault is mandatory so neither the backend nor one human alone can execute.
2. **Restricted Devnet Execution Account (Small Trades `<= $25`):** Holds only a small, explicitly funded Devnet allowance (e.g., 25–50 test USDC + minimal SOL for fees), visibly separated on the Treasury page from the Shared Multisig Treasury. The backend execution keypair can sign *only* for this restricted account, and only after the deterministic Policy Engine verifies:
   - Proposal status is `approved_auto` (Risk Agent did not reject),
   - Trade amount `<= policy.max_trade_size` and `<= $25`,
   - Daily spend + trade `<= policy.daily_spending_limit`,
   - Post-trade stablecoin reserve `>= policy.min_stablecoin_reserve`,
   - Post-trade token exposure `<= policy.max_token_exposure`,
   - Token is in `policy.approved_tokens` and route is in `policy.approved_routes`,
   - Quote slippage `<= policy.max_slippage` and quote age `<= 60s`.
   - Proposal has not already been executed (enforced via DB unique constraint + `SELECT ... FOR UPDATE` state transition).

### 4.3 Devnet Execution Route Strategy

Because Jupiter's main aggregator targets Solana Mainnet-beta and most long-tail tokens on CoinGecko do not have active Devnet AMM liquidity pools, our `ExecutionRouteProvider` supports two **explicitly labeled** approved Devnet routes:
1. **Devnet Pool Swap (`devnet-amm`):** When an active Devnet Raydium/Orca pool exists for the token pair, Treasurer fetches a live Devnet pool quote and builds the swap instruction.
2. **Devnet Treasury Test Swap (`devnet-test-escrow`):** For CoinGecko-tracked tokens without a Devnet AMM pool (the common case in Devnet demos), the Treasurer compares a real-time CoinGecko USD reference price to prepare an atomic Devnet SPL execution against a controlled Devnet counterparty/escrow mint (`Test USDC` -> `Devnet Wrapped Asset` + Solana Memo anchor containing `proposal_id`, `quote_hash`, and `policy_version`). The UI and Audit Log explicitly label this as `Devnet Test Swap Route`—never pretending a Mainnet AMM swap occurred.

---

## 5. Market Data & Stale/Missing Data Handling

1. **Primary Source — CoinGecko API:**
   - Endpoints used:
     - `/api/v3/search/trending` (Scout trending discovery)
     - `/api/v3/coins/markets` (market cap, 24h volume, price, 24h change)
     - `/api/v3/coins/{id}` and `/api/v3/coins/{id}/market_chart` (Analyst 7d/30d historical price & volume, liquidity/ticker spread)
     - `/api/v3/simple/price` (Treasurer market reference price check)
   - Rate limits & caching: Short-TTL server-side cache (`60s` for quotes, `300s` for discovery/charts) with explicit `fetched_at` timestamps persisted in `evidence_snapshots`.
2. **Secondary Source — Solana Devnet RPC:**
   - Mint existence check (`getParsedAccountInfo`), decimals, token supply, top largest accounts (`getTokenLargestAccounts`) for Devnet holder concentration when testing Devnet SPL tokens, and live treasury balances (`getBalance`, `getParsedTokenAccountsByOwner`).
3. **Failure & Staleness Rules (Enforced by Policy Engine):**
   - If CoinGecko returns 429/5xx or times out: mark data fetch status as `unavailable`, record an audit event, and **never** fabricate fallback numbers.
   - If reference price evidence is older than `MAX_PRICE_AGE_SECONDS` (default `120s` for Treasurer execution prep, `900s` for Analyst research): Treasurer **blocks** quote authorization with `ERR_STALE_MARKET_DATA`.
   - If liquidity or holder concentration is unavailable for a token, Analyst records `unavailable` with reason, and Risk Agent automatically flags `MISSING_LIQUIDITY_DATA` / `MISSING_HOLDER_DATA` as an explicit risk factor.

---

## 6. Security Architecture

- **Zero Private Keys in Client, Repo, Logs, or Prompts:**
  - Human member signatures happen exclusively client-side via Solana Wallet Adapter (`signTransaction`).
  - Only the restricted Devnet Small-Trade Executor keypair (if enabled for `<= $25` auto-execution) is loaded from a server-only environment variable (`DEVNET_SMALL_EXECUTOR_SECRET`), never exposed to `NEXT_PUBLIC_*`, never logged, and never injected into any AI prompt.
- **Wallet-Authenticated Mutating Endpoints:**
  - Policy updates, human votes, approvals, and transaction submissions require an authenticated committee member session verified via Ed25519 signed challenge (`tweetnacl` / `@solana/web3.js`) against `members.wallet_address`.
- **Idempotency & Duplicate Execution Prevention:**
  - `proposals` enforces atomic status transitions (`WHERE status IN (...)`).
  - `transactions` carries a unique partial index on `(proposal_id)` for non-failed execution records (`status IN ('pending', 'submitted', 'confirmed')`) plus an `idempotency_key` column.
- **Tamper-Evident Audit Log:**
  - `audit_events` has database triggers rejecting `UPDATE` and `DELETE` operations, plus a SHA-256 `prev_hash` / `event_hash` chain per committee so any out-of-band modification is detectable.
- **Server / Client Env Split & Audit Canonicalization:**
  - `src/lib/config/public-env.ts` isolates client-safe `NEXT_PUBLIC_*` schemas so server secrets (`COINGECKO_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, LLM API keys) and `ServerEnvSchema` never enter `.next/static/`.
  - `src/lib/db/audit.ts` canonicalizes JSON keys recursively (`canonicalizeJson`) before SHA-256 hashing so PostgreSQL `jsonb` key reordering never breaks `verifyAuditChain()`, and retries `23505` conflicts against `uq_audit_prev_hash_per_committee`.
- **Strict AI Output Validation:**
  - Every agent response is parsed as JSON and validated with Zod before persistence. Invalid outputs trigger at most one repair/retry attempt; repeated failure marks the step `failed` and blocks progression. Deterministic checks pin Risk decisions (`REJECT` / `REQUEST_MORE_DATA`), verify every cited `evidenceSnapshotId`, and prevent an LLM from waiving policy checks or mint verification.
