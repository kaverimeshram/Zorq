# AI Investment Committee — Agent Workflow & Structured Schemas

**Orchestrator:** Typed LangGraph-style `StateGraph` (`src/lib/agents/state-graph.ts` & `src/lib/agents/graph.ts`, modeled directly on `@langchain/langgraph` semantics; offline sandbox prevented installing `@langchain/langgraph` from npm, and our graph state interface remains drop-in compatible).  
**Validation:** Every LLM response is validated with Zod (`src/lib/schemas/agents.ts`) with at most 1 repair attempt before failing closed (`AGENT_OUTPUT_INVALID`). Deterministic server-side checks pin CoinGecko/Devnet evidence fields (`verifyCitedClaimsAgainstEvidence`) and enforce Risk `ACCEPT`/`REJECT`/`REQUEST_MORE_DATA` floors and `isTokenApproved` mint+id verification so external LLMs cannot waive missing evidence or policy rules. In Milestone 2, Treasurer runs strictly in **preparation-only** mode (`executionStatusNote: "PREPARATION_ONLY_NO_M2_EXECUTION"`) and records unavailable Devnet swap quotes explicitly as `"unavailable"`.

---

## 1. LangGraph State Machine

```mermaid
stateDiagram-v2
    [*] --> ScoutNode: Trigger Scan / Seed Proposal
    ScoutNode --> AnalystNode: Proposal Created (discovered)
    AnalystNode --> RiskNode: Evidence & Memo Persisted
    RiskNode --> PolicyGate: Independent Risk Assessment Persisted

    PolicyGate --> BlockedByRisk: Risk Rejects OR Policy Violation
    PolicyGate --> ApprovedAuto: Small <= $25 & Auto Enabled & Clean
    PolicyGate --> AwaitingHuman: Medium ($25-$100) or Large (>$100)

    AwaitingHuman --> AnalystNode: Chair Requests More Research
    AwaitingHuman --> RejectedByHuman: Chair Rejects
    AwaitingHuman --> ApprovedHuman: Required Signers Approve

    ApprovedAuto --> TreasurerNode: Prepare & Verify Quote
    ApprovedHuman --> TreasurerNode: Prepare & Verify Quote

    TreasurerNode --> ExecutionPolicyRecheck: Quote & Slippage Verified
    ExecutionPolicyRecheck --> BlockedByRisk: Active Policy Lowered / Stale Quote
    ExecutionPolicyRecheck --> DevnetExecution: Validated

    DevnetExecution --> Executed: Confirmed on Solana Devnet
    BlockedByRisk --> [*]
    RejectedByHuman --> [*]
    Executed --> [*]
```

---

## 2. Antigravity / 100x Role Mapping

Consistent with the workspace's 100x configuration (`~/.100x/config.json`) and Section 6 ("Do not assume that different agent roles require different model providers"):

| Committee Role | Responsibility | Model Profile | Reasoning & Output Rule |
|---|---|---|---|
| **Scout** | Discover & score opportunities from CoinGecko data | Fast model (`flash` / fast Gemini) | High throughput, strict JSON, never executes trades |
| **Analyst** | Deep due diligence & evidence-backed memo | Strongest coding/analysis model (`Gemini 4 Hydrogen, high effort`) | Must cite persisted `evidence_snapshots` IDs; marks missing data `unavailable` |
| **Risk Agent** | Adversarial challenge & policy/exit review | Independent reasoning model (`pro` / independent review prompt) | Never sees Analyst's prose recommendation as authoritative; inspects raw metrics & policy limits directly |
| **Treasurer** | Allocation math, quote vs market check, tx prep | Strongest deterministic/coding model (`Gemini 4 Hydrogen, high effort`) | Computes slippage & builds tx only after policy approval; never signs Squads multisig |

---

## 3. Graph State Interface (`CommitteeGraphState`)

```ts
export interface CommitteeGraphState {
  committeeId: string;
  proposalId: string;
  policyVersionId: string;
  tokenAddress: string;
  coingeckoId: string;
  proposedAmountUsd: number;
  evidenceIds: string[];
  analystReportId: string | null;
  riskAssessmentId: string | null;
  policyResult: {
    allowed: boolean;
    tier: 'small_auto' | 'medium_chair' | 'large_multisig';
    violations: string[];
  } | null;
  humanDecision: {
    status: 'pending' | 'approved' | 'rejected' | 'request_research';
    approvedAmountUsd?: number;
  };
  transactionId: string | null;
  terminalStatus: string | null;
}
```

---

## 4. Strict Zod Output Schemas (`src/lib/schemas/agents.ts`)

### 4.1 Scout Output Schema
```ts
export const ScoutOutputSchema = z.object({
  candidates: z.array(
    z.object({
      coingeckoId: z.string().min(1),
      tokenAddress: z.string().min(32).max(44),
      tokenSymbol: z.string().min(1).max(20),
      tokenName: z.string().min(1).max(80),
      network: z.literal('devnet'),
      suggestedAmountUsd: z.number().positive(),
      marketMetrics: z.object({
        priceUsd: z.number().nonnegative().nullable(),
        marketCapUsd: z.number().nonnegative().nullable(),
        volume24hUsd: z.number().nonnegative().nullable(),
        priceChange24hPct: z.number().nullable(),
        liquidityUsd: z.number().nonnegative().nullable(),
      }),
      discoveryReason: z.string().min(20).max(600),
      initialOpportunityScore: z.number().min(0).max(100),
      dataSource: z.string().min(1),
      observedAt: z.string().datetime(),
    })
  ).min(1).max(5),
});
```

### 4.2 Evidence Claim Contract (Used by Analyst & Risk)
Every numeric claim in `AnalystOutputSchema` and `RiskOutputSchema` must bind to a persisted `evidence_snapshots` row:
```ts
export const CitedClaimSchema = z.object({
  claim: z.string().min(10),
  evidenceSnapshotId: z.string().uuid(),
  value: z.number().nullable(),
  unit: z.string(),
  source: z.string(),
  endpointRef: z.string(),
  observedAt: z.string().datetime(),
  dataStatus: z.enum(['available', 'unavailable', 'stale']),
});
```

### 4.3 Analyst Output Schema
```ts
export const AnalystOutputSchema = z.object({
  recommendation: z.enum(['investigate', 'approve', 'caution', 'reject']),
  confidence: z.number().min(0).max(1),
  thesisSummary: z.string().min(30).max(800),
  priceAndVolumeAnalysis: z.string().min(20),
  liquidityAssessment: z.string().min(20),
  holderConcentrationStatus: z.enum(['available', 'unavailable']),
  holderConcentrationNotes: z.string().min(10),
  securitySignals: z.array(z.string()),
  unavailableDataFields: z.array(z.string()),
  citedClaims: z.array(CitedClaimSchema).min(2),
});
```

### 4.4 Risk Agent Output Schema (Independent Adversarial Review)
To ensure genuine disagreement rather than consensus theater, the Risk Agent node is invoked with:
- Raw `evidence_snapshots` (price, volume, liquidity, volatility, RPC supply/holders),
- Live treasury balances (total USD, stablecoin reserve USD, current token exposure),
- Active `treasury_policies` limits,
- Proposal amount (`proposedAmountUsd`),
- **And only** a factual summary of Analyst's cited claims (not Analyst's confidence score as justification).

```ts
export const RiskOutputSchema = z.object({
  riskScore: z.number().min(0).max(100),
  classification: z.enum(['low', 'medium', 'high', 'critical']),
  recommendation: z.enum(['approve', 'caution', 'reject', 'needs_more_research']),
  confidence: z.number().min(0).max(1),
  objections: z.array(
    z.object({
      title: z.string().min(5),
      severity: z.enum(['low', 'medium', 'high', 'critical']),
      rationale: z.string().min(20),
      evidenceSnapshotId: z.string().uuid().nullable(),
    })
  ).min(1),
  policyViolations: z.array(z.string()),
  reasonsToReject: z.array(z.string()),
  reconsiderationConditions: z.array(z.string()),
  missingOrUnreliableEvidence: z.array(z.string()),
  disagreementWithAnalyst: z.string().min(20),
});
```

### 4.5 Treasurer Output Schema
```ts
export const TreasurerOutputSchema = z.object({
  recommendation: z.enum(['ready_to_execute', 'block']),
  confidence: z.number().min(0).max(1),
  proposedAllocationUsd: z.number().positive(),
  routeId: z.string().min(1),
  quotePriceUsd: z.number().positive(),
  marketReferencePriceUsd: z.number().positive(),
  expectedSlippageBps: z.number().int().min(0),
  slippageWithinPolicy: z.boolean(),
  checksSummary: z.array(z.string()).min(3),
  blockingReason: z.string().nullable(),
});
```

---

## 5. Failure, Retry & Fail-Closed Guarantees

1. **Schema Repair Limit:** If an LLM response fails `JSON.parse` or `safeParse`, the adapter performs at most **1** repair call appending the Zod error path. If the second attempt fails, the proposal transitions to `failed` and logs `AGENT_OUTPUT_INVALID` to `audit_events`.
2. **Evidence Integrity Check:** Before persisting `AnalystReport`, server code verifies every `evidenceSnapshotId` in `citedClaims` actually exists in `evidence_snapshots` for that `proposalId`. Hallucinated UUIDs are rejected.
3. **Mandatory Risk Blocking:** If `riskAssessment.classification === 'critical'` OR `riskOutput.recommendation === 'reject'` OR `policyResult.allowed === false`, the graph transitions immediately to `blocked_by_risk` and **never** reaches `TreasurerNode` unless the Human Chair explicitly updates the proposal size or policy and re-runs deliberation.
4. **Human Interrupt & Re-Check:** For Medium and Large trades, LangGraph pauses at `AwaitingHuman` (`interrupt()`). Upon Human Chair approval, execution still runs `ExecutionPolicyRecheck` against the **current** active `treasury_policies` row—guaranteeing Step 10–11 of the Demo Story ("human lowers treasury limit -> similar proposal is now blocked").
