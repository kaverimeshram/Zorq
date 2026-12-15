# Zorq

[![Watch the Zorq demo on YouTube](docs/banner.png)](https://www.youtube.com/watch?v=4vT_9CJnmYc)

[![Live demo](https://img.shields.io/badge/live-zorq--agent.vercel.app-eb6200)](https://zorq-agent.vercel.app) [![Try it](https://img.shields.io/badge/try_it-60_seconds-24493a)](https://zorq-agent.vercel.app/try) ![Solana Devnet](https://img.shields.io/badge/Solana-Devnet-9945FF) ![Squads v4](https://img.shields.io/badge/Squads-v4_multisig-8a5cf0) ![CoinGecko](https://img.shields.io/badge/data-CoinGecko-8dc63f)

**[Watch the 2-minute demo on YouTube](https://www.youtube.com/watch?v=4vT_9CJnmYc)** · [Try it without a wallet](https://zorq-agent.vercel.app/try)

**Zorq turns Solana token research into trade proposals your team can vote on.** Four AI agents use CoinGecko data to present the case for a trade, flag risks and suggest a position size. Your team sets the rules for who must sign. Squads v4 controls access to the vault. The demo moves test USDC into escrow on Solana Devnet, not through a mainnet swap.

**Who it's for:** DAOs, crypto startups and investment clubs whose treasury already sits in a Squads multisig.

Built for the Long Tail hackathon (CoinGecko API × Superteam), **AI Agents** track.

### What a judge can check in 60 seconds
1. Open [/try](https://zorq-agent.vercel.app/try) and paste a Solana token mint. Compare CoinGecko liquidity, holder concentration and token flags. The shortcut buttons supply addresses, not results. Unlike the homepage illustrations, these checks use API data.
2. Pick SOL, move the slider and check the rules. The current balances, prices and policy determine the answer. The video’s 105 tUSDC receipt is a **past transfer**, not a promise that the same amount passes today.
3. Click **Create my demo wallet** and sign an approve vote. Solana verifies and records the vote on Devnet. Zorq also simulates a proposal against the Squads multisig. The demo wallet is not a member, so the simulation returns `NotAMember`. The vote does not transfer funds.
4. Open any proposal: a six-step bar shows market data → research → challenge → rules → people sign → vault moves.
5. Open [Transactions](https://zorq-agent.vercel.app/transactions): each Devnet transaction is explained in one sentence, with an Explorer link.

### Screenshots
| Homepage | Judge sandbox: Squads refuses a demo wallet |
|---|---|
| ![Zorq homepage](docs/screenshots/home.png) | ![Judge sandbox on /try](docs/screenshots/sandbox.png) |
| **Proposal: six steps from data to vault** | **Transactions in plain English** |
| ![Executed proposal](docs/screenshots/proposal.png) | ![Transactions page](docs/screenshots/transactions.png) |

### Who signs
The [default policy](src/lib/policy/defaults.ts) applies these tiers **only after** all other checks pass. See [Treasury](https://zorq-agent.vercel.app/treasury) for the active policy.

- **Up to $100:** the Chair signs. The demo's Chair spending limit is 100 tUSDC per day, escrow only.
- **Above $100 and up to $150:** both members must approve through the 2-of-2 Squads multisig.
- **Optional autopilot, off by default:** eligible trades up to $25 can use a separate Squads spending limit (25 tUSDC per day, escrow only).

The autopilot endpoint supports Vercel Cron and manual runs by a Chair or Signer. See the [audit log](https://zorq-agent.vercel.app/audit) for recorded activity.

## The problem

DAOs and small crypto teams keep treasuries in multisigs, but every trade decision is a Discord thread: someone shills a token, nobody checks liquidity or holder concentration, and signers approve what they don't understand. Pure "AI trading bots" are worse: nobody can audit why they bought, and they hold keys.

Zorq sits in between. Agents do the research work and leave a cited paper trail. They can never sign or move funds. Humans and the Squads multisig keep custody.

## Proof on Devnet

| What | Link |
|---|---|
| Squads v4 multisig created (Chair + Signer) | [tx](https://explorer.solana.com/tx/47aPb34xUii4J2eyeRHGYsTP7jsXbXMVuNM4Cbohbz6ommpXAq5Hy26uZktRnBJC77pQY6z1D1TFxFARZMxFNTuF?cluster=devnet) · multisig `CjvRYpz9TfrX33irqhcY9cjm69WPxGsMyaJAq9Pryyp7` |
| Multisig raised to **2-of-2** and a Chair-only spending limit (100 tUSDC/day, escrow only) added, in one Squads config transaction | [tx](https://explorer.solana.com/tx/5tQT2sfibRKsaUssrPb9NWhRDRqZFZr7cMgXwLBebeZxthfnSomzQhLYYhKCu1Z2P3tfoZbVK6tLBGKnmRBJaAFS?cluster=devnet) · limit `FHfPpvEZ5pcJXB5PrsWbECros6vk4KAxfRfPDKDkZa8B` |
| Chair-only trade ($50) through the Chair spending limit | [tx](https://explorer.solana.com/tx/4n7Vm9dZhyCyWZuM6n4RU2zSgYra6gVA7mkSAZv82eGRQJn2WNmWSDLvSY6iEaT75pK1sCeWsbgQAoo22YPxJd9L?cluster=devnet) |
| $105 trade under 2-of-2: the Chair creates, proposes and approves the vault transaction (1 of 2, nothing moves) → the Signer approves and executes it from the proposal page | [Chair tx](https://explorer.solana.com/tx/2v2nhKCNKBxtDh6jNVvNTXM54yJ3uCNP6Sa3UFLsMvS9kYkKsYADGavDVjDvyCfinkKRip3Z81Mnrng2HA1GcmYp?cluster=devnet) · [Signer tx](https://explorer.solana.com/tx/4H2kXPtiLEkG8vTU2LxDYtfYnAVpqTViHNCr8hAUwEiKSoSN6xVQnLPu2C7myJbLJpkFRMX2vrMrUgHMseeni2Uh?cluster=devnet) |
| Approved proposal executed through the Squads vault (create → propose → approve → execute, vault pays 25 tUSDC to the swap escrow) | [tx](https://explorer.solana.com/tx/4L6SLr9zGG2eCY9DC9oHJasCovJ6LajxNaMXUmKUSufPMoybcYjpakvDeeL6qjyhqAhqj1Yy6tgT9pfgk1cbcT2i?cluster=devnet) |
| Second governed execution | [tx](https://explorer.solana.com/tx/4v3SHWfCUiW3rJZDTHvRyYX7Hv2jVLBbca4E6vLxq5384ZVnC4Z5cdVjEp2VTDAN9WmKSHcuJ4iUd4gpnuRtEuzG?cluster=devnet) |
| Squads spending limit added (25 tUSDC/day, restricted executor, escrow-only destination) | [tx](https://explorer.solana.com/tx/4BEDQCi71WMbJkHeJ8xbbZzt7nB1ZbcY4S9s4g7e4x2tYA2bJ6M3Zc8mGRRZ8SNDYDerPyfR2xERET1mrwq3aJwT?cluster=devnet) · limit `GD7QDzveNdQM3aUGqRvQQA6RqiPKgeyR3LTowFB8YKPA` |
| Autopilot: Gemini agents approved a $25 trade and it executed with no human through the spending limit (`SpendingLimitUse`) | [tx](https://explorer.solana.com/tx/i9LZtEjVov36Euby2kGd6As4eQbxvWRqmFSysmtiMp1BcMFE5BCTPrYUajkgtMgKatU9w2sgMvNFkUmqdJJKZY9?cluster=devnet) |
| Autopilot again the same day: the committee approved, but Squads refused it on-chain because the daily cap was used up | nothing moved (by design) |
| Full flow on the live deployment (real Supabase): Chair bootstrap → Scout → agents → wallet-signed vote → Squads vault execution | [tx](https://explorer.solana.com/tx/3J83QmtQDuD32v5yyunGG7TtKcZPSgiZ3En5B1fZUECVVQC2yoFSkVmnGDfPH2DtkZvnzfaCqxSY28eLra5qt4dy?cluster=devnet) |

## How it works

```
Scout ──► Analyst ──► Risk ──► Treasurer ──► Policy engine ──► Human vote ──► Squads vault tx
 finds      cited       vetoes     sizes the      deterministic    Chair (+ Signer   create, propose,
 ideas      research    weak       trade from     rules, no AI     above $100)       approve, execute
                        theses     live quote                                        on Devnet
```

1. **Scout** scans CoinGecko's trending Solana DEX pools (`/onchain/networks/solana/trending_pools`) for long-tail tokens, plus markets and trending data, and promotes candidates into proposals. Autopilot keeps Scout to the policy allowlist, so the agent never acts alone on a long-tail token.
2. **Analyst** writes the thesis. Every claim cites an evidence snapshot (endpoint, value, timestamp). Missing data is reported as unavailable, never guessed.
3. **Risk** independently challenges the thesis and can reject it: thin DEX liquidity, top-10 holder concentration, honeypot flags, active mint or freeze authority, drawdown, price staleness.
4. **Treasurer** sizes the trade against the live treasury balance and a fresh CoinGecko price, and attaches a read-only **Jupiter mainnet quote** for the same size (route, fill price, and its gap to CoinGecko spot in bps) as evidence.
5. **Policy engine** (plain TypeScript, no model) checks trade size, exposure, stablecoin reserve, slippage, price age and the daily limit, then decides who must approve.
6. **Humans** vote with wallet-signed requests. Up to $100 needs the Chair; above $100 needs the Chair and a second signer. Restricted auto-execution (≤ $25) is off by default.
7. **Execution**: up to $100 the Chair signs one Squads spending-limit transfer. Above $100 the Chair signs a transaction that creates the Squads vault transaction, opens its proposal and approves it; the second signer then approves and executes it from the same proposal page. The vault moves stablecoin to the execution escrow, and a memo anchors the proposal ID and quote hash. The receipt and every step land in a hash-chained audit log.

### CoinGecko data the agents use

| Endpoint | Used by | For |
|---|---|---|
| `/onchain/networks/solana/trending_pools` | Scout | Long-tail discovery: tokens trending on Solana DEXes, with pool liquidity and mint |
| `/coins/markets`, `/search/trending` | Scout | Candidate discovery |
| `/coins/{id}`, `/coins/{id}/market_chart` | Analyst, Risk | Price, market cap, volume, ticker spread, 30-day drawdown and volatility |
| `/simple/price` | Treasurer | Fresh quote for sizing (stale prices fail closed) |
| `/onchain/networks/solana/tokens/{address}?include=top_pools` | Analyst, Risk | DEX liquidity, 24h DEX volume, FDV, top pools for any Solana token, including long-tail tokens with no CoinGecko coin page |
| `/onchain/networks/solana/tokens/{address}/info` | Analyst, Risk | Holder count and distribution, mint/freeze authority, honeypot flag, GeckoTerminal score |

## Security model

- **Agents never hold keys.** They write research; only wallets sign.
- **Wallet-signed mutations.** Every write carries an Ed25519 signature over action, committee, target, timestamp, single-use nonce and body hash. Replays are rejected.
- **Roles.** Chair, Signer and Observer, enforced server-side. In production the first Chair can only be `BOOTSTRAP_CHAIR_WALLET`.
- **Devnet only.** The server verifies the Devnet genesis hash before any transaction.
- **Supabase RLS.** Browsers get read-only access; policy publishing and audit writes go through the server with the service role. Production refuses writes if Supabase isn't configured.
- **Hardening.** CSP and security headers, 64 KB body limit, per-IP rate limits (agent routes share one counter in Supabase across serverless instances), RPC timeouts. API keys stay server-side.

## Run it locally

Prerequisites: Node 20+, pnpm, a Supabase project, a CoinGecko API key, and a Devnet wallet with about 5 SOL.

```bash
pnpm install
cp .env.example .env.local        # fill in Supabase, CoinGecko and wallet values
```

1. **Database**: run `supabase/migrations/0001` to `0007`, then `supabase/seed.sql` (Supabase SQL editor or `supabase db push`).
2. **Squads multisig** (pays from your Devnet wallet):
   ```bash
   node scripts/squads-devnet-setup.mjs --create-key chair.json --members chair.json,signer.json --threshold 1
   ```
   Put the printed multisig and vault addresses in `NEXT_PUBLIC_MULTISIG_ADDRESS` and `NEXT_PUBLIC_TREASURY_VAULT_ADDRESS`.
3. **Fund the treasury** with a Devnet test stablecoin (tUSDC):
   ```bash
   node scripts/devnet-fund-treasury.mjs --chair-key chair.json
   ```
   Put the printed mint in `NEXT_PUBLIC_TEST_STABLECOIN_MINT`.
4. **Point the committee at your accounts** and clear the seed's placeholder members:
   ```bash
   node scripts/configure-supabase-committee.mjs
   ```
5. **Start**:
   ```bash
   pnpm build && pnpm start
   ```
   Open http://localhost:3000, connect the `BOOTSTRAP_CHAIR_WALLET` wallet (Phantom or Solflare on Devnet) and register as Chair.
6. **Optional, headless end-to-end run** (needs `DEVNET_CHAIR_SECRET` and `DEVNET_SIGNER_SECRET` as base58 secret keys in `.env.local`; never use real wallets):
   ```bash
   VERIFY_BASE_URL=http://127.0.0.1:3000 node scripts/devnet-full-flow.mjs
   ```

### Environment variables

See [`.env.example`](.env.example). The important ones:

| Variable | Purpose |
|---|---|
| `COINGECKO_API_KEY`, `COINGECKO_API_BASE_URL`, `COINGECKO_IS_PRO` | CoinGecko access (Analyst plan: `https://pro-api.coingecko.com/api/v3`, `true`) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Persistence (service role stays server-side) |
| `BOOTSTRAP_CHAIR_WALLET` | The only wallet allowed to become the first Chair |
| `NEXT_PUBLIC_MULTISIG_ADDRESS`, `NEXT_PUBLIC_TREASURY_VAULT_ADDRESS` | Squads multisig and vault |
| `NEXT_PUBLIC_TEST_STABLECOIN_MINT`, `DEVNET_ESCROW_RECIPIENT` | Treasury stablecoin and the execution escrow |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` | Optional LLM reasoning; without one, agents run in deterministic evidence mode |

## Tests

```bash
pnpm typecheck && pnpm lint && pnpm test
```

Unit tests cover the policy engine, wallet-auth replay protection, CoinGecko parsing (including on-chain endpoints), agent grounding and the Squads vault transaction builder.

## Limitations

- **Devnet only.** Execution moves test stablecoin from the Squads vault to an escrow account instead of swapping on a DEX, because Devnet has no liquid pool for the test token.
- **Jupiter quotes are reference evidence.** The Devnet trade pays the escrow; the mainnet route is quoted, not sent.

## Project structure

```
src/app            Next.js routes: homepage, /dashboard workspace, API routes
src/lib/agents     Scout, Analyst, Risk, Treasurer, LLM adapter
src/lib/policy     Deterministic policy engine and defaults
src/lib/market     CoinGecko client and on-chain normalization
src/lib/solana     Devnet guard, quotes, Squads v4 builders, execution service
supabase           Migrations and seed
scripts            Devnet setup, funding, configuration and end-to-end runs
docs               Architecture, agent workflow, API contracts, schema
```

## License

No license file is currently present in this repository. All rights reserved by the author unless otherwise stated.
