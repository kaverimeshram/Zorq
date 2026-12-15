import { DEFAULT_POLICY_LIMITS as LIMITS } from "@/lib/policy/defaults";

export const RULES = [
  "NETWORK_DEVNET_ONLY",
  "APPROVED_TOKEN_MINT",
  "APPROVED_ROUTE",
  "RISK_NOT_BLOCKING",
  "MARKET_DATA_FRESHNESS",
  "MAX_TRADE_SIZE_USD",
  "MAX_SINGLE_TRADE_PCT",
  "MAX_TOKEN_EXPOSURE_PCT",
  "MIN_STABLECOIN_RESERVE_USD",
  "DAILY_SPENDING_LIMIT_USD",
  "MAX_SLIPPAGE_BPS",
] as const;

export const AGENTS = {
  scout: {
    name: "Scout",
    role: "Opportunity finder",
    id: "KL-SCT",
    can: "Can't create trades or vote",
    reads: "CoinGecko trending",
    writes: "opportunities",
    title: "Opportunities with receipts",
    text: "A short list of tokens worth a look, each with the market snapshot it was found in, so anyone can check what Scout actually saw.",
    chips: ["CoinGecko", "evidence_snapshots"],
    thread: [
      ["scout", "Scout", "Scan done. 2 tokens on the approved list moved more than 3% today."],
      ["scout", "Scout", "Opened opportunity for SOL. Snapshot ids: ev-1, ev-2, ev-3."],
      ["chair", "Chair", "Send it to Analyst."],
    ],
  },
  analyst: {
    name: "Analyst",
    role: "Research memo",
    id: "KL-ANL",
    can: "Can't approve or execute",
    reads: "30d chart · RPC",
    writes: "research memo",
    title: "A memo where every number has a source",
    text: "Bull case, bear case and confidence, with each figure linked to an evidence snapshot. If a metric is missing, the memo says unavailable.",
    chips: ["dataStatus", "citations checked"],
    thread: [
      ["analyst", "Analyst", "Thesis: liquidity up 18% over 30d (ev-2)."],
      ["analyst", "Analyst", "Top-holder concentration: unavailable. Not estimated."],
      ["risk", "Risk", "Noted. I'll weigh that in my review."],
    ],
  },
  risk: {
    name: "Risk",
    role: "Independent challenger",
    id: "KL-RSK",
    can: "Can't be overruled by Analyst",
    reads: "memo · treasury",
    writes: "ACCEPT · REJECT · MORE DATA",
    title: "A real second opinion",
    text: "Risk reads the memo cold and checks reserve, size, liquidity, staleness and volatility. A REJECT ends the proposal before policy even runs.",
    chips: ["ACCEPT", "REJECT", "REQUEST_MORE_DATA"],
    thread: [
      ["risk", "Risk", `Price is 4 minutes old. Policy allows ${LIMITS.maxPriceAgeSeconds} seconds.`],
      ["risk", "Risk", "REQUEST_MORE_DATA: refresh the price, then I'll review."],
      ["treasurer", "Treasurer", "Holding until Risk clears it."],
    ],
  },
  treasurer: {
    name: "Treasurer",
    role: "Allocation & transaction",
    id: "KL-TRS",
    can: "Can't sign or broadcast",
    reads: "fresh spot price",
    writes: "trade plan · tx",
    title: "A trade plan the gate can check",
    text: "Size in USD and tokens, route, slippage and a fresh price, handed straight to the policy engine. After approval the executor simulates, then broadcasts.",
    chips: ["devnet-test-escrow", "simulate-tx"],
    thread: [
      ["treasurer", "Treasurer", `Plan: $60 test USDC → SOL, slippage cap ${LIMITS.maxSlippageBps} bps.`],
      ["gate", "Policy gate", `${RULES.length} / ${RULES.length} pass. REQUIRES_HUMAN_APPROVAL.`],
      ["chair", "Chair", "Signed. Go ahead and simulate."],
    ],
  },
} as const;

export const NODES = [
  ["Evidence snapshots", "Every market number saved with an id and a time.", 500, 40, "#evid"],
  ["Bull & bear case", "The Analyst's memo, with confidence.", 800, 110, "#analyst"],
  ["Risk verdict", "Accept, reject or ask for more data.", 900, 300, "#risk"],
  ["Policy result", "Each rule passes or fails with a reason.", 800, 500, "#gate"],
  ["Approval quorum", "Who signed, with which wallet and nonce.", 500, 590, "#chair"],
  ["Simulation", "A Devnet dry run before anything is sent.", 200, 500, "#treasurer"],
  ["Audit hash", "Linked to the step before it.", 100, 300, "#audit"],
  ["Data status", "available, stale or unavailable. Never guessed.", 200, 110, "#scout"],
] as const;

export const STEPS = [
  {
    name: "Discover",
    title: "Scout finds an opportunity.",
    text: "Trending and top-market tokens from CoinGecko, filtered to the committee's approved list.",
    line: "GET /search/trending · 3 snapshots saved",
    m: "scout",
    blob: "radial-gradient(circle at 40% 35%,#9fe0b4,#3fb56b 70%)",
    chips: ["CoinGecko", "approved tokens only", "snapshot ev-1"],
    card: [
      ["Token", "SOL"],
      ["24h move", "+4.2% · example"],
      ["Source", "coingecko"],
      ["Status", "opportunity opened"],
    ],
  },
  {
    name: "Research",
    title: "Analyst writes the memo.",
    text: "A 30-day chart, on-chain mint checks and a cited thesis. Unknowns stay unknown.",
    line: "citations validated · 3 / 3",
    m: "analyst",
    blob: "radial-gradient(circle at 40% 35%,#b9cbf6,#3b6fe0 70%)",
    chips: ["30d market_chart", "mint verified", "confidence: medium"],
    card: [
      ["Thesis", "liquidity improving"],
      ["Evidence", "ev-1 · ev-2 · ev-3"],
      ["Holders", "unavailable"],
      ["Confidence", "medium"],
    ],
  },
  {
    name: "Challenge",
    title: "Risk argues back.",
    text: "An independent review of reserve, size, liquidity, staleness and volatility.",
    line: "verdict: ACCEPT · reduce size",
    m: "risk",
    blob: "radial-gradient(circle at 40% 35%,#f6b2ab,#e2483d 70%)",
    chips: ["reserve ok", "price fresh", "ACCEPT"],
    card: [
      ["Reserve after", `above $${LIMITS.minStablecoinReserveUsd} floor`],
      ["Price age", "38 s · example"],
      ["Volatility", "inside band"],
      ["Verdict", "ACCEPT"],
    ],
  },
  {
    name: "Gate",
    title: "Code checks the policy.",
    text: "The deterministic policy engine decides if the trade is allowed and how many humans must sign.",
    line: "REQUIRES_HUMAN_APPROVAL",
    m: "gate",
    blob: "radial-gradient(circle at 40% 35%,#a9d1b8,#2f6b4f 70%)",
    chips: [`${RULES.length} / ${RULES.length} pass`, "no LLM", "tier: medium"],
    card: [
      ["Network", "devnet ✓"],
      ["Mint", "approved ✓"],
      ["Size", `$60 ≤ $${LIMITS.maxTradeSizeUsd} ✓`],
      ["Decision", "Chair must sign"],
    ],
  },
  {
    name: "Sign",
    title: "The Chair signs.",
    text: "An Ed25519 wallet signature over the exact request, or a Squads v4 multisig proposal for larger trades.",
    line: "x-wallet-signature · nonce consumed",
    m: "chair",
    dark: true,
    blob: "radial-gradient(circle at 40% 35%,#ffd2ab,#eb6200 70%)",
    chips: ["Phantom", "Solflare", "Squads v4"],
    card: [
      ["Signer", "Chair · 7xKp…example"],
      ["Signed over", "sha256(body)"],
      ["Nonce", "single use ✓"],
      ["Window", "−5 min / +30 s"],
    ],
  },
  {
    name: "Settle",
    title: "Settle on Devnet.",
    text: "Fresh price, simulation, broadcast. It's marked confirmed only when the chain confirms it.",
    line: "simulate ok · broadcast · confirmed",
    m: "treasurer",
    dark: true,
    blob: "radial-gradient(circle at 40% 35%,#ffe3a3,#f2a516 70%)",
    chips: ["simulated", "confirmed on-chain", "audit #hash"],
    card: [
      ["Route", "devnet-test-escrow"],
      ["Simulation", "ok"],
      ["Status", "confirmed"],
      ["Audit", "linked to previous hash"],
    ],
  },
] as const;

export const INPUTS = [
  ["CoinGecko", "CG", "#8bc34a"],
  ["Solana RPC", "RPC", "#9d6bf2"],
  ["OpenAI", "AI", "#2e241d"],
  ["Anthropic", "AI", "#c96442"],
  ["Gemini", "AI", "#3b6fe0"],
  ["Phantom / Solflare", "W", "#ab9ff2"],
] as const;

export const OUTPUTS = [
  ["Restricted executor", `≤$${LIMITS.smallAutoLimitUsd}`, "#2f6b4f"],
  ["Chair approval", `$${LIMITS.mediumChairLimitUsd}`, "#eb6200"],
  ["Squads v4 vault", "2-of-n", "#8a5cf0"],
  ["Audit chain", "#", "#9a6a43"],
  ["Supabase", "DB", "#3ecf8e"],
] as const;

export const ROUTES = [
  [0, 1, "Scout asks CoinGecko what is trending", "market data in, opportunity out"],
  [2, 1, "Analyst and Risk reason with a model", "opinions are inputs, never approvals"],
  [5, 1, "A Chair wallet signs a $60 trade", "medium tier · one verified signature"],
  [5, 2, "Two signers approve a large trade", "Squads v4 proposal on Devnet"],
  [1, 3, "Every step is hashed", "tamper-evident audit chain"],
] as const;

export const INTEGRATIONS = [
  ["Solana", "◎", "#9d6bf2"],
  ["Squads v4", "SQ", "#8a5cf0"],
  ["Phantom", "PH", "#ab9ff2"],
  ["Solflare", "SF", "#f2a516"],
  ["CoinGecko", "CG", "#8bc34a"],
  ["Supabase", "DB", "#3ecf8e"],
  ["OpenAI", "AI", "#2e241d"],
  ["Anthropic", "AN", "#c96442"],
  ["Gemini", "GE", "#3b6fe0"],
  ["Next.js", "N", "#111"],
  ["TypeScript", "TS", "#2670ad"],
  ["Zod", "Z", "#3068b7"],
] as const;

export const COMMANDS = [
  ["c", "$ git clone https://github.com/kaverimeshram/Zorq && cd Zorq"],
  ["c", "$ pnpm install"],
  ["d", "  dependencies installed"],
  ["c", "$ node scripts/devnet-setup.mjs"],
  ["d", "  generated devnet treasury + executor keys"],
  ["d", "  wrote .env.local (devnet only)"],
  ["c", "$ pnpm dev"],
  ["o", "  ▲ ready on http://localhost:3000"],
  ["d", "  network: devnet · agents: deterministic"],
] as const;

export const FAQ = [
  [
    "Is this real money?",
    "No. Zorq only runs on Solana Devnet. Network, RPC URL and program IDs are checked, and mainnet is rejected.",
  ],
  [
    "Can an AI agent execute a trade on its own?",
    `Only if the committee turns autopilot on. By default the Chair signs eligible trades up to $${LIMITS.mediumChairLimitUsd}, and larger trades need a second signer too. Autopilot uses a separate Squads spending limit for small trades. No agent holds a treasury key.`,
  ],
  [
    "What happens when Analyst and Risk disagree?",
    "A REJECT stops the proposal, and REQUEST_MORE_DATA sends it back. Humans can ask for more research, which re-runs the agents and throws away earlier votes.",
  ],
  [
    "How are approvals verified?",
    "Each vote is an Ed25519 wallet signature over the action, committee, target, timestamp, a one-time nonce and a hash of the request body. Larger trades require a second signer through Squads v4.",
  ],
  [
    "Which AI models does it use?",
    "Gemini, OpenAI, Anthropic, or any OpenAI-compatible provider such as Groq, with automatic fallback if the first one fails. Without a key, the agents run in a deterministic mode. If every provider fails, Zorq says so rather than making something up.",
  ],
  [
    "What if market data is missing?",
    "It's shown as unavailable. Numbers are never zeroed or guessed, and a transaction is never shown as confirmed until the chain confirms it.",
  ],
  [
    "Can I host it myself?",
    "Yes. It's a Next.js app. Clone it, run the Devnet setup script, and add Supabase if you want data to persist.",
  ],
] as const;

export const COMPOSE = [
  "Approve the SOL proposal at $60. ",
  "Ask Analyst for holder data first. ",
  "Reject: price too stale. ",
] as const;
