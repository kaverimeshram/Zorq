# API Contracts

All API routes run server-side under `src/app/api/`, validate payloads via shared Zod schemas (`src/lib/schemas/request-schemas.ts`), never expose server credentials, and return structured errors `{ error: { code, message, details? } }`.

Mutating endpoints (`POST`, `PATCH`) require Ed25519 wallet auth headers (`x-wallet-address`, `x-wallet-signature`, `x-wallet-timestamp`, `x-wallet-nonce`) signed over `ai-investment-committee|action|committeeId|targetId|timestamp|nonce|bodySha256`.

## Endpoints Summary
- **Health**: `GET /api/health`
- **Committee & Governance**:
  - `GET /api/committee`, `PATCH /api/committee` (Chair)
  - `GET /api/committee/members`, `POST /api/committee/members` (Chair / guarded initial bootstrap)
  - `GET /api/committee/activity`
  - `POST /api/committee/workflow` (Chair/Signer)
  - `GET /api/governance`
- **Treasury & Policy**:
  - `GET /api/treasury` (live Devnet RPC vault balances + CoinGecko SPL/SOL valuation + Squads status + UTC daily spend)
  - `GET /api/policies`, `POST /api/policies` (Chair, atomic policy versioning)
  - `POST /api/policy/evaluate` (deterministic 11-rule evaluation)
- **Market Data (CoinGecko)**:
  - `GET /api/market/listings` (`/coins/markets` + `/search/trending`)
  - `GET /api/market/search?q=...` (`/search`)
  - `GET /api/market/tokens/[id]` (`/coins/{id}` + Devnet SPL mint check)
  - `GET /api/market/tokens/[id]/history?days=30` (`/coins/{id}/market_chart`)
  - `GET /api/evidence`
- **Opportunities, Agents & Proposals**:
  - `GET /api/opportunities`, `POST /api/opportunities/scan` (Chair/Signer), `GET /api/opportunities/[id]`, `POST /api/opportunities/[id]/proposal` (Chair/Signer)
  - `GET /api/agents/runs`, `GET /api/reports`
  - `GET /api/proposals`, `POST /api/proposals` (Chair/Signer), `GET /api/proposals/[id]`
  - `GET /api/proposals/[id]/reports`, `GET /api/proposals/[id]/evidence`, `GET /api/proposals/[id]/history`
  - `POST /api/proposals/[id]/deliberate` (Chair/Signer)
  - `POST /api/proposals/[id]/request-research`, `POST /api/proposals/[id]/submit-approval`, `POST /api/proposals/[id]/vote`, `POST /api/proposals/[id]/reject` (Chair/Signer)
- **Transactions & Audit**:
  - `POST /api/proposals/[id]/prepare-tx`, `POST /api/proposals/[id]/simulate-tx`, `POST /api/proposals/[id]/execute` (Chair/Signer)
  - `GET /api/transactions`, `GET /api/transactions/[id]`
  - `GET /api/audit` (returns committee-wide `chainValid` + filtered events)
