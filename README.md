<div align="center">

# AI Investment Committee

**A multi-agent crypto treasury governed by humans, constrained by deterministic policy, and settled on Solana Devnet.**

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue?logo=typescript)](https://www.typescriptlang.org)
[![Solana](https://img.shields.io/badge/Solana-Devnet-9945FF?logo=solana)](https://solana.com)
[![Tests](https://img.shields.io/badge/tests-53%20passing-brightgreen)](#testing)

</div>

---

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Architecture](#architecture)
- [Multi-Agent System](#multi-agent-system)
- [Investment Workflow](#investment-workflow)
- [Treasury Governance & Approvals](#treasury-governance--approvals)
- [Deterministic Policy Engine](#deterministic-policy-engine)
- [Solana & Blockchain Integrations](#solana--blockchain-integrations)
- [AI Providers](#ai-providers)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Database Setup](#database-setup)
- [API Overview](#api-overview)
- [Security Architecture](#security-architecture)
- [Implementation Status](#implementation-status)
- [Roadmap](#roadmap)
- [Contributing](#contributing)

---

## Overview

The AI Investment Committee is a governed treasury platform in which a committee of AI agents — Scout, Analyst, Risk, and Treasurer — independently research, challenge, and prepare cryptocurrency investment proposals, while human signers retain final authority over every transaction.

The core design principle is separation of power: agents can **discover, analyze, object, and prepare**, but they can never **authorize or execute**. Every execution path is gated by a deterministic policy engine and by cryptographically verified human approvals (Ed25519 wallet signatures or Squads v4 multisig).

> **Important:** This project targets **Solana Devnet only**. It manages no real funds, has no mainnet support, and never exposes private keys to the browser.

## Key Features

- **Four independent AI agents** with persisted reports, evidence citations, and execution telemetry
- **Deterministic policy engine** — 11 rules evaluated in code, never by the LLM
- **Ed25519 wallet authentication** — body-bound signatures, nonce replay protection, timestamp windows
- **Governance model** — Chair / Signer / Observer roles with configurable approval thresholds
- **CoinGecko market data** — real listings, search, token details, history, and trending signals
- **Solana Devnet execution** — restricted executor with spending limits, quote validation, simulation before broadcast
- **Squads v4 multisig** — official `@sqds/multisig` SDK builders for multisig creation, vault transactions, and approvals
- **Persistent or in-memory storage** — Supabase when configured, transparent preview store otherwise
- **Tamper-evident audit chain** — every state change produces a hashed audit event

## Architecture

```mermaid
flowchart TB
    subgraph Frontend["Next.js App (8 pages)"]
        UI[Committee Dashboard<br/>Opportunities · Proposals · Treasury<br/>Governance · Audit · Transactions]
    end

    subgraph API["API Layer (Next.js Route Handlers)"]
        Auth[Wallet Auth Middleware<br/>Ed25519 + nonce replay guard]
        Routes[Validated REST endpoints<br/>Zod schemas]
    end

    subgraph Agents["Agent Orchestration (LangGraph-style state graph)"]
        Scout[Scout]
        Analyst[Analyst]
        Risk[Risk Agent]
        Treasurer[Treasurer]
        Policy{{Deterministic<br/>Policy Engine}}
    end

    subgraph Data["Persistence"]
        Supabase[(Supabase Postgres<br/>+ RLS)]
        Memory[(In-memory preview store)]
    end

    subgraph External["External Services"]
        CG[CoinGecko API]
        RPC[Solana Devnet RPC]
        Raydium[Raydium Devnet AMM]
        LLM[OpenAI / Anthropic / Gemini]
        Squads[Squads v4 Program]
    end

    UI --> Routes --> Auth
    Routes --> Agents
    Scout --> CG
    Analyst --> CG
    Analyst --> RPC
    Treasurer --> RPC
    Treasurer --> Raydium
    Agents --> LLM
    Agents --> Policy
    Routes --> Supabase
    Routes --> Memory
    Policy --> Squads
```

The API layer is the only path to state changes. The policy engine sits **between** agent output and any transaction preparation — an LLM response can never reach the executor directly.

## Multi-Agent System

Each agent is a separately persisted, independently accountable stage with its own schema, telemetry (`provider`, `model`, `latencyMs`, token usage), and failure handling. Agents may disagree; disagreement is recorded, not resolved by fiat.

| Agent | Role | Inputs | Outputs | Cannot do |
|---|---|---|---|---|
| **Scout** | Market discovery | CoinGecko trending/markets | `Opportunity` + evidence snapshots + discovery rationale | Approve trades |
| **Analyst** | Investment thesis | Token details, 30d chart, on-chain mint data via RPC | Thesis, bull/bear cases, evidence-cited claims, `dataStatus` | Approve trades |
| **Risk Agent** | Independent challenge | Proposal + Analyst report + treasury snapshot | Objections, independent recommendation, policy-relevant flags | Be overridden by Analyst |
| **Treasurer** | Execution preparation | Treasury balances, quotes, slippage data | Allocation plan, transaction details, quote comparison | Authorize transactions |
| **Human Chairperson** | Final authority | All agent reports, policy verdict | Votes, approvals, execution authorization | Be impersonated by agents |

Agent runs are recorded in `agent_executions` with duration, model, provider, and output summaries. A failed agent run marks the proposal failed — downstream agents never proceed on fabricated results.

## Investment Workflow

```mermaid
stateDiagram-v2
    [*] --> Discovered: Scout finds opportunity
    Discovered --> UnderReview: Analyst report generated
    UnderReview --> Challenged: Risk assessment
    Challenged --> PolicyGate: Policy evaluation
    PolicyGate --> Rejected: BLOCKED / Risk REJECT
    PolicyGate --> AwaitingApproval: ALLOWED / REQUIRES_*
    PolicyGate --> ResearchRequested: request-more-research
    AwaitingApproval --> Rejected: vote threshold not met
    AwaitingApproval --> Approved: human approvals met
    Approved --> Prepared: transaction built + simulated
    Prepared --> Executed: authorized broadcast + confirmation
    Executed --> [*]
    ResearchRequested --> UnderReview: new evidence attached
```

Re-deliberation invalidates prior votes and approval decisions — stale approvals never carry over.

## Treasury Governance & Approvals

- **Roles**: `chair` (governance administration), `signer` (votes/approvals), `observer` (read-only).
- **Thresholds**: configurable per policy; e.g. `REQUIRES_SECOND_APPROVAL` needs two distinct signer signatures.
- **Authentication**: every mutating request carries an Ed25519 signature over the exact request body plus a timestamp and unique nonce. Replays, body substitutions, stale timestamps, and unknown wallets are rejected.
- **Squads v4**: committee members can be configured as a Squads multisig; its vault PDA is the on-chain treasury authority.

## Deterministic Policy Engine

`src/lib/policy/engine.ts` evaluates 11 rules in fixed order against a live treasury snapshot — never against LLM output:

1. Devnet-only network
2. Approved token & route allowlists
3. Risk Agent approval required
4. Market evidence freshness
5. Maximum trade USD
6. Maximum trade % of treasury
7. Maximum post-trade asset exposure
8. Minimum stablecoin reserve
9. Daily spending limit
10. Maximum slippage
11. Minimum liquidity

Decisions: `ALLOWED`, `REQUIRES_HUMAN_APPROVAL`, `REQUIRES_SECOND_APPROVAL`, `BLOCKED`. Policy changes invalidate previously authorized-but-noncompliant executions.

## Solana & Blockchain Integrations

| Component | Status | Notes |
|---|---|---|
| Devnet RPC | ✅ Live-verified | Health endpoint confirms genesis hash, blockhash, version |
| Treasury balances | ✅ Live-verified | Real `getBalance` + SPL token accounts via RPC |
| Restricted executor | ✅ Implemented | Separate authority, spending limits, fresh-quote + deviation checks, simulate-before-broadcast, idempotency |
| Devnet transaction broadcast | ⏳ Pending funding | Wallets generated; public faucets require manual funding (see below) |
| Raydium Devnet AMM | 🟡 Reachable | Real wSOL/devnet-USDC pool confirmed via `api-v3-devnet.raydium.io`; AMM execution path implemented, end-to-end swap pending funded executor |
| Squads v4 multisig | 🟡 Code complete | Official SDK builders + PDA inspection verified on Devnet; **multisig not yet deployed** (requires funded creator wallet) |

Two distinct execution paths exist and are **never conflated**:

- **Restricted executor path** — a dedicated hot executor key constrained by on-chain policy checks.
- **Test-escrow path** — explicitly labeled infrastructure testing only, not a DEX swap.

Squads status, precisely: PDA derivation, ProgramConfig lookup, member/threshold decoding, and all instruction builders are implemented and tested. `multisigCreateV2` has **not** been broadcast — the derived multisig PDA exists only as an address until funded and created.

## AI Providers

Configured via `COMMITTEE_LLM_MODE` (`auto` | `deterministic`):

| Provider | Env var | Models |
|---|---|---|
| OpenAI | `OPENAI_API_KEY` | `SCOUT_MODEL_ID`, `ANALYST_MODEL_ID`, `RISK_MODEL_ID`, `TREASURER_MODEL_ID` |
| Anthropic | `ANTHROPIC_API_KEY` | same |
| Gemini | `GEMINI_API_KEY` | same |

- `auto` mode uses configured keys with optional `ALLOW_AI_PROVIDER_FALLBACK=true`.
- `deterministic` mode produces evidence-backed reports **without** LLM calls — it never fabricates model output and is the default when no keys are set.
- All outputs are validated with Zod; malformed responses fail the agent run.

## Tech Stack

- **Framework**: Next.js 15 (App Router) + React + TypeScript
- **Styling**: Tailwind CSS, Lucide icons
- **Blockchain**: `@solana/web3.js`, `@sqds/multisig`, wallet adapters (Phantom, Solflare)
- **Data**: Supabase (Postgres + RLS) or in-memory preview store; `@supabase/supabase-js`
- **Validation**: Zod · **Tests**: Vitest · **Tooling**: ESLint

## Project Structure

```
src/
  app/                  # 8 pages + ~35 API route handlers
    api/                # market, opportunities, proposals, policy,
                        # treasury, governance, transactions, audit...
  lib/
    agents/             # scout, analyst, risk, treasurer, graph, llm, state-graph
    auth/               # Ed25519 wallet-auth (body-bound, replay-safe)
    config/             # env validation + startup diagnostics
    db/                 # Supabase repositories + preview fallback
    market/             # CoinGecko client (timeout, retry, cache, freshness)
    policy/             # deterministic engine + autonomy levels
    solana/             # connection, quotes, executor, execution-service,
                        # squads (inspection), squads-v4-sdk, dex-devnet
    schemas/            # shared Zod contracts
tests/                  # unit + integration suites (Vitest)
supabase/migrations/    # 0001_init, 0002_milestone2, 0003_milestone3_to_5
scripts/                # devnet-setup, squads-devnet-setup, live-e2e,
                        # verify-live
100x/                   # project state + review artifacts
docs/                   # architecture, api-contracts, agent-workflow,
                        # database-schema, roadmap
```

## Getting Started

**Prerequisites**: Node.js 20+, pnpm, a Solana CLI (optional, for key management).

```bash
git clone https://github.com/kaverimeshram/ai-investment-committee.git
cd ai-investment-committee
pnpm install
cp .env.example .env.local   # then fill in values (see below)
pnpm dev                     # http://localhost:3000
```

### Environment Variables

Full reference in [`.env.example`](.env.example). Minimum viable setup for local development:

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SOLANA_RPC_URL` | Devnet RPC (`https://api.devnet.solana.com`) |
| `NEXT_PUBLIC_TREASURY_VAULT_ADDRESS` | Treasury vault pubkey |
| `NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS` | Restricted executor pubkey |
| `NEXT_PUBLIC_TEST_STABLECOIN_MINT` | Devnet test USDC mint |
| `DEVNET_SMALL_EXECUTOR_SECRET` | Executor keypair JSON (**server-only**) |
| `DEVNET_ESCROW_RECIPIENT` | Test-escrow destination |
| `COMMITTEE_LLM_MODE` | `deterministic` or `auto` |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Optional; enables persistent DB |
| `COINGECKO_API_KEY` | Optional; raises rate limits |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` | Optional; enables LLM agents |

`scripts/devnet-setup.mjs` generates throwaway Devnet identities and writes `.env.local` automatically — **devnet keys only, never reuse for real funds**.

## Database Setup

```bash
# With Supabase CLI linked to your project:
supabase db push          # applies supabase/migrations/*.sql
psql $DATABASE_URL -f supabase/seed.sql   # optional committee seed
```

Without Supabase credentials the app runs a transparent in-memory preview store — all API routes work, data resets on restart. Migrations are forward-only; never edit applied migrations.

## API Overview

All endpoints are under `/api`. Mutating endpoints require wallet auth headers (`x-wallet-address`, `x-timestamp`, `x-nonce`, `x-signature`).

| Area | Endpoints |
|---|---|
| Health | `GET /api/health` — RPC, DB, provider diagnostics |
| Market | `GET /api/market/listings` · `/search` · `/tokens/{id}` · `/tokens/{id}/history` |
| Opportunities | `GET/POST /api/opportunities` · `POST /api/opportunities/scan` |
| Proposals | `GET/POST /api/proposals` · `/{id}/deliberate` · `/{id}/vote` · `/{id}/reject` · `/{id}/request-research` · `/{id}/submit-approval` |
| Execution | `/{id}/prepare-tx` · `/{id}/simulate-tx` · `/{id}/execute` |
| Policy | `GET /api/policies` · `POST /api/policy/evaluate` |
| Treasury | `GET /api/treasury` — live on-chain balances |
| Governance | `GET /api/governance` · `/api/committee/members` · `/api/committee/activity` |
| Transactions | `GET /api/transactions` · `/{id}` |
| Audit | `GET /api/audit` |

See [`docs/api-contracts.md`](docs/api-contracts.md) for schemas.

## Security Architecture

- **Server-only secrets**: keypairs and service-role keys never reach the client bundle; env validation runs at startup (`src/lib/config/`).
- **Devnet-only enforcement**: network, RPC URL, and program IDs are validated; mainnet is rejected.
- **No key material in logs or responses**; signatures verified against body bytes before any state change.
- **Replay protection**: unique nonces + timestamp windows per request.
- **Authorization layering**: role check → policy engine → human approval → simulation → broadcast. Each layer independently enforced.
- **Input validation**: Zod on every route; invalid updates rejected.
- **Honest reporting**: missing metrics are `unavailable`, never zeroed; a submitted transaction is never reported confirmed without on-chain confirmation.

## Implementation Status

Verified live (this revision): CoinGecko market/search/tokens, Devnet RPC + genesis verification, treasury balance reads, full agent pipeline (deterministic mode), wallet auth attack rejection, policy evaluation, and the rejected-proposal path.

Pending external configuration: Supabase persistence, LLM provider keys, funded Devnet wallets (broadcast), and Squads multisig deployment.

See [`.100x/STATE.md`](.100x/STATE.md) for the authoritative integration matrix.

## Roadmap

- [ ] Supabase live persistence with RLS verification
- [ ] LLM-backed agent runs (OpenAI/Anthropic/Gemini)
- [ ] Funded Devnet wallets → first authorized broadcast + confirmation
- [ ] Squads v4 `multisigCreateV2` deployment on Devnet
- [ ] End-to-end Raydium Devnet swap via restricted executor
- [ ] Mainnet-beta evaluation (explicit future decision only)

## Contributing

1. Fork and branch from `main`.
2. `pnpm test && pnpm typecheck && pnpm lint && pnpm build` must pass.
3. Add tests for new integrations; never mock what can be verified live.
4. Follow the existing module layout under `src/lib/`; keep agents unable to authorize execution.
5. Open a PR describing the change and its verification evidence.

## License

No license file is currently present in this repository — all rights reserved by the author unless otherwise stated.

---

<p align="center">Built for governed, auditable, human-in-the-loop treasury automation on Solana Devnet.</p>
