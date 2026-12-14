# Product Marketing Context

**Document version:** v1
**Last updated:** 2026-12-15

## Product Overview

**One-liner:** Give AI your treasury. Not your keys.
**What it does:** Four AI agents (Scout, Analyst, Risk, Treasurer) research Solana tokens with live CoinGecko market and on-chain data and propose treasury trades. Deterministic policy decides who must sign. Small trades run through a Squads v4 spending limit; larger ones need the Chair, and above $100 both signers of a 2-of-2 Squads multisig.
**Product category:** AI treasury agent for Solana teams (shelf: treasury management / multisig tooling).
**Product type:** Open-source web app (Next.js + Supabase), Solana Devnet.
**Business model:** None yet. Hackathon build. [NEED: pricing decision]

## Target Audience

**Target companies:** DAOs, protocol treasuries, crypto startups and investment clubs whose treasury already sits in a Squads multisig.
**Decision-makers:** Treasury signers, ops leads, founders.
**Primary use case:** Let an agent handle research and small trades without giving it custody.
**Jobs to be done:**

- Get a researched, challenged view on a token before the signers vote.
- Run small rebalances without a meeting, inside a cap the signers set once.
- Keep an audit trail of why every trade happened.

## Problems & Pain Points

**Core problem:** Treasury trades are decided in chat threads; nobody checks liquidity or holder concentration, and signers approve what they don't understand.
**Why alternatives fall short:**

- Trading bots hold a hot key; a bug or a hack can drain the wallet.
- Manual multisig makes every small trade a meeting, and research is ad hoc.
  **What it costs them:** Missed trades, rugged positions, signer fatigue.
  **Emotional tension:** Fear of handing an AI the keys.

## Competitive Landscape

**Direct:** Other hackathon agents with Squads spending limits (e.g. earnest, countersign, sworn) — fewer show research + challenge + human vote + on-chain limits together.
**Secondary:** Trading bots with a hot wallet — no custody separation.
**Indirect:** Manual multisig votes in Discord — slow, no research trail.

## Differentiation

**Key differentiators:**

- The agent's limit is a Squads spending limit, enforced by Solana, not by our server.
- A Risk agent whose job is to reject the Analyst's thesis.
- Policy in plain TypeScript; no LLM can approve a trade.
- Judges can sign a vote on /try and watch Squads refuse their wallet (`NotAMember`).

## Objections

| Objection                      | Response                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| "I won't give an AI my keys."  | It never gets them. Agents hold no treasury key; Squads caps the only key that can trade alone. |
| "What if the agent is hacked?" | It can still only spend $25/day; Solana refuses anything over the limit.                        |
| "Is this a real swap?"         | Not yet. Devnet trades pay an escrow; a live Jupiter mainnet quote is attached as reference.    |
| "Which models?"                | Gemini, OpenAI, Anthropic or Groq, with fallback; deterministic mode without a key.             |

**Anti-persona:** Retail traders wanting a fully autonomous high-frequency bot.

## Switching Dynamics

**Push:** Bot-wallet hacks; slow multisig votes.
**Pull:** Agent does the work; Solana enforces the cap.
**Habit:** Existing Discord + Squads routine.
**Anxiety:** AI custody, new tooling risk.

## Customer Language

**How they describe the problem:** [NEED: verbatim quotes from DAO signers]
**Words to use:** treasury, signers, spending limit, cap, on-chain, keys.
**Words to avoid:** "DEX swap" (it's an escrow transfer on Devnet), "only" / "first" (unverified), "bank-grade", "mainnet".
**Glossary:**

| Term           | Meaning                                                 |
| -------------- | ------------------------------------------------------- |
| Chair          | Signer who approves trades up to $100                   |
| Spending limit | Squads v4 per-day cap a member can spend without a vote |
| Policy gate    | 11 deterministic rules run before any vote              |

## Brand Values

**1. The agent never holds the keys.** You keep custody.
_Costs us:_ no fully autonomous mode beyond the spending limit.
**2. Missing data says unavailable.** Nothing is zeroed or guessed.
_Costs us:_ agents fail closed when CoinGecko evidence is missing.
**3. Rules in code, not prompts.** No model can talk past the policy.
_Costs us:_ less flexible than letting the LLM decide.

**Where each one is enforced:**

1. Squads spending limits and 2-of-2 multisig on Devnet.
2. Evidence checks in the agent pipeline.
3. `src/lib/policy` deterministic evaluator.

## Brand Voice

| Attribute       | Means                             | Doesn't mean  | Example line                           |
| --------------- | --------------------------------- | ------------- | -------------------------------------- |
| Plain           | Short sentences, real numbers     | Dumbed down   | "Up to $25 the agent trades alone."    |
| Provable        | Every claim links to a tx or code | Hype          | "See a real trade on Solana"           |
| Calm about risk | Names the failure case            | Fearmongering | "Even a hacked agent can't overspend." |

## Proof Points

**Metrics:** 2-of-2 Squads multisig; $25/day agent cap and $100/day Chair cap on-chain; 69 passing tests; real Devnet transactions linked in README.
**Customers:** None yet. [NEED: design partner]
**Testimonials:** None yet. [NEED: quote]

## Goals

**Business goal:** Win the CoinGecko Long Tail hackathon (AI Agents track); then sign design partners.
**Conversion action:** Visitor opens /try and signs a sandbox vote.
**Current metrics:** [NEED: analytics]

## Learnings

| Date | Learning | Evidence | Applies to | Status |
| ---- | -------- | -------- | ---------- | ------ |
|      |          |          |            |        |

## Changelog

- v1 (2026-12-15) — Initial context, auto-drafted from the codebase and README.
