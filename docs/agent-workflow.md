# Multi-Agent Workflow & Deterministic Policy Gate

## LLM Execution & Telemetry (`src/lib/agents/llm.ts`)
- Tracks `provider`, `latencyMs`, and `tokenUsage` (`promptTokens`, `completionTokens`, `totalTokens`) on every completion and persists telemetry inside `agent_executions.output_summary`.
- Handles HTTP `429`/`502`/`503` transient retries (`1` retry) and explicit opt-in secondary provider failover (`ALLOW_AI_PROVIDER_FALLBACK=true` in `auto` mode across configured OpenAI/Anthropic/Gemini keys). Never substitutes hardcoded stubs when an external AI provider fails.

## Committee Orchestration (`src/lib/agents/graph.ts`)
1. **Scout (`scout.ts`)**: Fetches CoinGecko `/search/trending` and `/coins/markets`, persists `opportunities` and `evidence_snapshots`, explains discovery signals. Cannot approve trades.
2. **Analyst (`analyst.ts`)**: Analyzes CoinGecko `/coins/{id}` and 30d `/market_chart`, validates Devnet SPL mints and concentration via RPC, records `dataStatus` (`available | stale | unavailable`) honestly, validates all numerical citations against snapshot IDs.
3. **Risk Agent (`risk.ts`)**: Independently challenges Analyst conclusions, inspects treasury reserve/size/liquidity/staleness/volatility, emits `ACCEPT`, `REJECT`, or `REQUEST_MORE_DATA`.
4. **Pre-Policy Gate (`policy_gate` node)**: Halts `REJECT` / `blocked_by_risk` / `needs_more_data` paths and clears stale downstream state + prior-round votes before Treasurer executes.
5. **Treasurer (`treasurer.ts`)**: Fetches fresh CoinGecko spot price (`/simple/price`), computes bounded USD/token allocations, prefers `devnet-test-escrow` over unavailable `devnet-amm`, and hands output to the deterministic Policy Engine.
6. **Deterministic Policy Engine (`src/lib/policy/engine.ts`)**: Evaluates 11 hard rules outside AI:
   - `NETWORK_DEVNET_ONLY`
   - `APPROVED_TOKEN_MINT`
   - `APPROVED_ROUTE`
   - `RISK_NOT_BLOCKING`
   - `MARKET_DATA_FRESHNESS`
   - `MAX_TRADE_SIZE_USD`
   - `MAX_SINGLE_TRADE_PCT`
   - `MAX_TOKEN_EXPOSURE_PCT`
   - `MIN_STABLECOIN_RESERVE_USD`
   - `DAILY_SPENDING_LIMIT_USD`
   - `MAX_SLIPPAGE_BPS` / `MIN_LIQUIDITY_USD`
   Produces `ALLOWED`, `REQUIRES_HUMAN_APPROVAL`, `REQUIRES_SECOND_APPROVAL`, or `BLOCKED` and creates an `approval_request` when human quorum is required.
