# System Architecture

## Overview
The AI Investment Committee separates **AI Intelligence**, **Deterministic Treasury Policy**, **Human Governance Auth**, and **Solana Devnet Execution** into isolated modules so LLM outputs can never directly authorize or sign fund movements.

```
[CoinGecko REST API] ──▶ [Scout / Analyst / Risk / Treasurer Agents]
                                     │
                                     ▼
                    [Typed StateGraph Orchestrator]
                                     │
                                     ▼
            [Deterministic Policy Engine (11 Rules, Non-AI)]
               ├── BLOCKED ──────────────────────▶ [blocked_by_risk]
               ├── ALLOWED (small_auto) ─────────▶ [approved_auto]
               └── HUMAN / SECOND APPROVAL ──────▶ [approval_requests]
                                                          │
                         ┌────────────────────────────────┘
                         ▼
      [Ed25519 Replay-Proof Wallet Governance (Chair/Signer)]
                         │
                         ▼
   [Execution Service: Quote -> Prepare -> Devnet Simulate -> Signed Execute]
      ├── restricted_auto (DEVNET_SMALL_EXECUTOR_SECRET, vault-isolated)
      └── squads_multisig (Wallet-signed Memo + Squads v4 PDA Anchor)
```

## Key Architectural Guarantees
1. **Devnet-Only Network Enforcement**: Mainnet URLs and `"mainnet"` route inputs fail schema validation (`devnetRpcUrlSchema`, `PrepareTransactionBodySchema`, `ExecuteTransactionBodySchema`) and policy evaluation (`NETWORK_DEVNET_ONLY`), complemented by `verifyDevnetGenesisHash`.
2. **Replay-Proof, Body-Bound Wallet Auth (`src/lib/auth/`)**: Every mutating `POST`/`PATCH` endpoint verifies Ed25519 signatures over `ai-investment-committee|action|committeeId|targetId|timestamp|nonce|bodySha256`, enforces asymmetric `-5m / +30s` clock skew, consumes single-use nonces in `auth_nonces`, and checks active RBAC roles (`chair`, `signer`, `observer`).
3. **Deterministic Policy Authority**: LLM proposals are re-validated by `evaluateTreasuryPolicy` (`src/lib/policy/engine.ts`) at deliberation, submission, voting, preparation, and execution against live CoinGecko prices and Devnet vault balances.
4. **Execution Message Binding**: `prepareProposalTransaction` stores `prepared_tx_base64` and `prepared_message_sha256` on the transaction row. `simulateProposalTransaction` and `executeProposalTransaction` enforce exact byte-for-byte message matching, `verifySignatures()`, and single-flight committee locking (`withCommitteeLock`).
5. **Cryptographic Audit Integrity**: Append-only SHA-256 hash chaining (`src/lib/db/audit.ts`) with committee-wide verification from `GENESIS` (`verifyCommitteeAuditChain`).

## Implementation Choices (Offline-Resilient)
- Orchestration (`src/lib/agents/state-graph.ts`), Base58 (`src/lib/solana/base58.ts`), and Ed25519 SPKI verification (`src/lib/auth/wallet-auth.ts`) are implemented directly in TypeScript / Node `node:crypto` + `@solana/web3.js` without third-party runtime dependencies that would conflict across environments.
- Squads v4 integration (`src/lib/solana/squads.ts`) parses Anchor `Multisig` accounts directly via `sha256("account:Multisig")` discriminator and builds simulated/signed governance Memo + PDA anchors (`squadsTxStatus: "memo_anchor_confirmed"`).
