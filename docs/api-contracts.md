# AI Investment Committee — API Contracts

All API endpoints are implemented as Next.js App Router route handlers under `src/app/api/**`.  
Every request and response is validated with Zod (`src/lib/schemas/api.ts`).  
Mutating human actions require a valid Solana Ed25519 signature (`x-wallet-address`, `x-wallet-signature`, `x-wallet-timestamp`) verified server-side against `members.wallet_address`.

---

## 1. Error Envelope & Standard Codes

Every error response uses:
```json
{
  "error": {
    "code": "ERR_POLICY_VIOLATION",
    "message": "Proposed trade ($150.00) exceeds active maxTradeSizeUsd ($100.00).",
    "details": {
      "policyVersion": 2,
      "violations": ["MAX_TRADE_SIZE_EXCEEDED"]
    }
  }
}
```

| HTTP Status | Code | Meaning |
|---:|---|---|
| `400` | `ERR_VALIDATION` | Zod schema or Solana address validation failed |
| `401` | `ERR_UNAUTHORIZED` | Missing or invalid wallet signature / expired timestamp (> 5m) |
| `403` | `ERR_FORBIDDEN_ROLE` | Wallet is not an active `chair` / `signer` in the committee |
| `403` | `ERR_POLICY_VIOLATION` | Deterministic Policy Engine rejected the action |
| `403` | `ERR_RISK_BLOCKED` | Risk Agent rejected proposal; execution forbidden |
| `404` | `ERR_NOT_FOUND` | Committee, proposal, or transaction not found |
| `409` | `ERR_INVALID_STATE` | State transition illegal or proposal already executed |
| `422` | `ERR_STALE_MARKET_DATA` | Market data or swap quote exceeded max age threshold |
| `502` | `ERR_UPSTREAM_DATA` | CoinGecko or Solana Devnet RPC unavailable |

---

## 2. Endpoints

### `GET /api/health`
Returns server status, Solana Devnet RPC reachability, CoinGecko connectivity, and active 100x model configuration summary (no secrets).
- **Response `200`:**
  `{ ok: boolean, network: 'devnet', db: 'ok' | 'error', solanaRpc: 'ok' | 'error', coingecko: 'ok' | 'error' }`

---

### `GET /api/committee`
Returns the active Devnet committee, members, active policy version, and high-level dashboard counts.
- **Response `200`:**
  `{ committee: Committee, members: Member[], activePolicy: TreasuryPolicy, stats: { activeProposals: number, pendingApprovals: number, executedTodayUsd: number } }`

---

### `GET /api/treasury`
Fetches live Solana Devnet balances for both the **Shared Squads Multisig Vault** and the **Restricted Devnet Execution Account**, plus USD valuations from CoinGecko (marked `stale` or `unavailable` if CoinGecko fails).
- **Response `200`:**
  ```json
  {
    "network": "devnet",
    "multisigVault": {
      "address": "string",
      "solBalance": 2.5,
      "tokens": [{ "mint": "string", "symbol": "tUSDC", "amount": 500, "usdValue": 500, "priceStatus": "available" }],
      "totalUsd": 850.00
    },
    "restrictedExecutionAccount": {
      "address": "string",
      "enabled": true,
      "solBalance": 0.2,
      "tokens": [{ "mint": "string", "symbol": "tUSDC", "amount": 25, "usdValue": 25, "priceStatus": "available" }],
      "totalUsd": 25.00
    },
    "observedAt": "2026-12-14T12:00:00Z"
  }
  ```

---

### `GET /api/policies` & `POST /api/policies`
- `GET`: Lists all `treasury_policies` versions for the committee (used on Treasury & Audit Log pages).
- `POST`: Creates a **new immutable policy version** (`version = previous + 1`), marks prior version `is_active = false`, and appends a `POLICY_UPDATED` event to `audit_events`. Requires `chair` role.
- **Request Body (`POST`):**
  ```json
  {
    "maxTradeSizeUsd": 50,
    "maxTokenExposurePct": 20,
    "minStablecoinReserveUsd": 200,
    "maxSlippageBps": 150,
    "dailySpendingLimitUsd": 150,
    "smallAutoLimitUsd": 25,
    "mediumChairLimitUsd": 100,
    "autoExecutionEnabled": true,
    "approvedTokens": [{ "symbol": "SOL", "mint": "So11111...", "coingeckoId": "solana" }],
    "approvedRoutes": ["devnet-amm", "devnet-test-escrow"],
    "changeReason": "Lower max trade size to $50 after committee review"
  }
  ```
- **Response `201`:** `{ policy: TreasuryPolicy }`

---

### `POST /api/opportunities/scan` & `GET /api/opportunities`
- `GET /api/opportunities`: Lists persisted CoinGecko market opportunities (`?limit=25`) with attached evidence snapshots.
- `POST /api/opportunities/scan`: Triggers the **Scout Agent** to fetch live CoinGecko trending/markets data, score candidates, persist `opportunities` + `evidence_snapshots`, and optionally promote the top candidate (`promoteTopCandidate`). Returns `502 ERR_UPSTREAM_DATA` on CoinGecko outage without inventing metrics.
- **Request Body (`POST`):** `{ maxCandidates?: number, promoteTopCandidate?: boolean }` (default `3`, max `5`)
- **Response `201`:**
  `{ opportunities: Opportunity[], candidates: ScoutCandidate[], promotedProposal: ProposalRecord | null, modelId: string, fetchedAt: string, endpointRefs: string[] }`

---

### `GET /api/proposals/[id]/reports` & `GET /api/proposals/[id]/evidence` (plus `/api/reports` & `/api/evidence`)
- Retrieve structured `agent_reports`, `riskAssessment`, `treasurerProposal`, and `evidence_snapshots` scoped to a proposal or filtered via `?proposalId=` / `?opportunityId=`.

---

### `POST /api/committee/workflow`
Executes the full Milestone 2 LangGraph workflow (`Scout -> Analyst -> Risk Agent -> PolicyGate -> Treasurer -> Proposal`) from an existing `proposalId`, an `opportunityId`, explicit `coingeckoId`, or a fresh Scout CoinGecko scan (non-executing preparation only in Milestone 2; returns `409 ERR_INVALID_STATE` if `proposalId` is already `'researching'` or non-deliberable).

---

### `GET /api/proposals` & `POST /api/proposals`
- `GET`: Lists proposals with latest Analyst recommendation, Risk classification, and transaction status. Query params: `?status=...`.
- `POST`: Manually seed or submit an opportunity into the pipeline (useful for testing specific tokens or demo scenarios) with validated Solana mint and CoinGecko ID.
- **Request Body (`POST`):**
  `{ coingeckoId: string, tokenAddress: string, tokenSymbol: string, tokenName: string, proposedAmountUsd: number, discoveryReason: string }`
- **Response `201`:** `{ proposal: Proposal }`

---

### `GET /api/proposals/[id]`
Returns full proposal details: proposal record, linked `policyVersion`, all `evidence_snapshots`, all `agent_reports` (Scout, Analyst, Risk, Treasurer), `riskAssessment`, `votes`, and `transactions`.

---

### `POST /api/proposals/[id]/deliberate`
Runs the **Analyst -> Risk -> Policy Classification** workflow for a `discovered` or `needs_more_research` proposal.
- Analyst fetches CoinGecko history/volume/markets + Solana Devnet RPC supply/holders, saves `evidence_snapshots`, and writes a structured `AgentReport`.
- Risk Agent independently evaluates `evidence_snapshots`, proposal size, live treasury balances, and active `treasury_policies`, then writes `AgentReport` + `RiskAssessment`.
- Deterministic Policy Engine evaluates hard rules and transitions status to:
  - `blocked_by_risk` (if Risk Agent rejects or policy check fails),
  - `approved_auto` (if `amount <= smallAutoLimitUsd`, `autoExecutionEnabled`, Risk Agent does not reject, and all policy checks pass),
  - `awaiting_approval` (Medium or Large).
- **Request Body:** `{ proposedAmountUsd?: number, forceRefresh?: boolean }`
- **Response `200`:**
  `{ proposal: Proposal, analystReport: AgentReport, riskReport: AgentReport, riskAssessment: RiskAssessment, policyCheck: PolicyEvaluationResult }`

---

### `POST /api/proposals/[id]/vote`
Submits a Human Chair or Second Signer vote (`approve` | `reject` | `request_research`).
- Requires valid wallet signature from an active `chair` or `signer`.
- If `chair` votes `approve` and optionally reduces `approvedAmountUsd` (e.g., human approves a limited `$20` or `$40` allocation after reading Risk objections), the Policy Engine re-evaluates against the **currently active** `treasury_policies` version before allowing approval!
- If `decision === 'request_research'`, transitions proposal back to `researching` / triggers re-deliberation.
- **Request Body:**
  `{ decision: 'approve' | 'reject' | 'request_research', approvedAmountUsd?: number, comment: string }`
- **Response `200`:**
  `{ proposal: Proposal, vote: Vote, requiredSigners: number, collectedApprovals: number }`

---

### `POST /api/proposals/[id]/prepare-tx`
Invokes the **Treasurer Agent** + **Execution Route Provider** + **Policy Engine**:
1. Verifies proposal is `approved` or `approved_auto` (and NOT `blocked_by_risk` or `rejected`).
2. Re-evaluates all policy rules against the **latest active policy version** (so a lowered limit blocks execution even if the proposal was evaluated earlier).
3. Fetches fresh quote and CoinGecko market reference price, checks age (`<= 120s`) and slippage (`<= maxSlippageBps`).
4. Builds either:
   - A **Squads v4 Multisig Transaction** (`tx_prepared`, returns serialized unsigned/partially-signed transaction or Squads proposal instruction for Wallet Adapter signing), OR
   - A **Restricted Devnet Execution Transaction** (`restricted_auto`, only when `tier === 'small_auto'` and `autoExecutionEnabled === true`).
- **Response `200`:**
  `{ transaction: TransactionRecord, serializedTxBase64?: string, squadsProposalPda?: string, quoteCheck: QuoteVerification }`

---

### `POST /api/proposals/[id]/execute`
Submits or finalizes Devnet execution and verifies on-chain confirmation.
- For `squads_multisig`: accepts the signed transaction signature (or executes the approved Squads proposal on Devnet), confirms via `confirmTransaction`, and verifies the on-chain Squads execution state.
- For `restricted_auto`: re-runs Policy Engine inside a DB transaction lock (`idempotencyKey`), signs with the server-side restricted Devnet small-trade keypair, submits to Solana Devnet, and confirms.
- Records `transaction_signature`, updates `proposal.status = 'executed'`, and writes `TX_CONFIRMED` to `audit_events`.
- **Request Body:** `{ transactionId: string, signedTxSignature?: string }`
- **Response `200`:**
  `{ transaction: TransactionRecord, explorerUrl: string }`

---

### `GET /api/audit`
Returns paginated chronological `audit_events` for the committee, including hash-chain verification status (`chainValid: boolean`).
- Query params: `?proposalId=...&eventType=...&limit=50&offset=0`
- **Response `200`:**
  `{ events: AuditEvent[], chainValid: boolean, total: number }`
