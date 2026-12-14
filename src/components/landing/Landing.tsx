import Link from "next/link";
import { ZorqMark } from "@/components/brand/AgentAvatar";
import { DEFAULT_POLICY_LIMITS as LIMITS } from "@/lib/policy/defaults";
import { Icon, Symbols } from "./Icons";
import { INTEGRATIONS } from "./examples";
import { CommitteeDemo, PolicyDemo, Scan, RulePreview, Quorum } from "./CommitteeDemo";
import { Handoff, Story, Flow, ProposalMap } from "./Workflow";
import { LandingEffects, Terminal, Composer, Questions } from "./Motion";

export function Landing() {
  return (
    <div className="landing">
      <Symbols />
      <LandingEffects />
      <header className="hdr">
        <div className="bar">
          <a className="logo" href="#top">
            <span className="m">
              <ZorqMark />
            </span>
            zorq
          </a>
          <nav className="nav" aria-label="Main">
            <a href="#how">How it works</a>
            <a href="#who">Who it&apos;s for</a>
            <a href="#security">Security</a>
            <a href="#faq">FAQ</a>
            <a href="/try">Try it</a>
          </nav>
          <span className="sep"></span>
          <a className="gh" href="https://github.com/kaverimeshram/Zorq">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 0a8 8 0 00-2.5 15.6c.4 0 .5-.2.5-.4v-1.5c-2.2.5-2.7-1-2.7-1-.4-.9-.9-1.2-.9-1.2-.7-.5.1-.5.1-.5.8.1 1.2.8 1.2.8.7 1.3 1.9.9 2.3.7.1-.5.3-.9.5-1.1-1.8-.2-3.6-.9-3.6-4 0-.9.3-1.6.8-2.1-.1-.2-.4-1 .1-2.1 0 0 .7-.2 2.2.8a7.4 7.4 0 014 0c1.5-1 2.2-.8 2.2-.8.4 1.1.2 1.9.1 2.1.5.6.8 1.3.8 2.1 0 3.1-1.9 3.8-3.6 4 .3.3.6.8.6 1.5v2.2c0 .2.1.5.6.4A8 8 0 008 0z" />
            </svg>
            Repository
          </a>
          <Link className="btn btn-dark" href="/dashboard" prefetch={false}>
            Open the app
          </Link>
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="wrap">
            <p className="eyebrow settle">
              <span className="dot live"></span> Live on Devnet · Squads v4 · CoinGecko
            </p>
            <h1 className="h-display h1">
              <span className="w settle">Give</span>{" "}
              <span className="w settle" style={{ animationDelay: ".06s" }}>
                AI
              </span>{" "}
              <span className="w settle" style={{ animationDelay: ".12s" }}>
                your
              </span>{" "}
              <span className="w settle" style={{ animationDelay: ".18s" }}>
                treasury.
              </span>
              <br />
              <span className="w settle" style={{ animationDelay: ".26s" }}>
                Not
              </span>{" "}
              <span className="w settle" style={{ animationDelay: ".3s" }}>
                your
              </span>{" "}
              <span className="w settle hl" style={{ animationDelay: ".38s" }}>
                keys.
              </span>{" "}
              <span className="m bob" style={{ animationDelay: ".34s" }}>
                <ZorqMark animated />
              </span>
            </h1>
            <p className="lead settle" style={{ animationDelay: ".45s" }}>
              Zorq&apos;s AI agents research Solana tokens with live CoinGecko data and propose trades for
              your team&apos;s treasury. Small trades run inside an on-chain spending limit, bigger ones wait
              for your signers, and Solana enforces every limit. Even a hacked agent can&apos;t overspend.
            </p>
            <div className="acts settle" style={{ animationDelay: ".5s" }}>
              <a className="btn btn-dark" href="/try">
                Try it in 60 seconds →
              </a>
              <a
                className="btn btn-soft"
                href="https://explorer.solana.com/tx/4H2kXPtiLEkG8vTU2LxDYtfYnAVpqTViHNCr8hAUwEiKSoSN6xVQnLPu2C7myJbLJpkFRMX2vrMrUgHMseeni2Uh?cluster=devnet"
                target="_blank"
                rel="noreferrer"
              >
                See a real trade on Solana
              </a>
            </div>
            <p className="micro settle" style={{ animationDelay: ".55s" }}>
              No wallet or signup needed. Devnet only, no real funds.
            </p>
            <ul className="proof settle" style={{ animationDelay: ".6s" }} aria-label="What is already live">
              <li>
                <a
                  href="https://explorer.solana.com/address/CjvRYpz9TfrX33irqhcY9cjm69WPxGsMyaJAq9Pryyp7?cluster=devnet"
                  target="_blank"
                  rel="noreferrer"
                >
                  <b>2-of-2</b>
                  <span>Squads multisig holds the funds</span>
                </a>
              </li>
              <li>
                <b>${LIMITS.smallAutoLimitUsd}/day</b>
                <span>agent cap, enforced on-chain</span>
              </li>
              <li>
                <b>4 agents</b>
                <span>research, challenge and size every trade</span>
              </li>
              <li>
                <b>0 keys</b>
                <span>held by any agent</span>
              </li>
            </ul>

            <ol className="steps3 settle" style={{ animationDelay: ".55s" }} aria-label="How Zorq works">
              <li>
                <b>1. Agents research</b>
                <span>Scout finds a token, Analyst makes the case, Risk tries to kill it.</span>
              </li>
              <li>
                <b>2. Rules decide</b>
                <span>
                  Up to ${LIMITS.smallAutoLimitUsd} the agent trades alone. Up to $
                  {LIMITS.mediumChairLimitUsd} the Chair signs. Above that, both signers.
                </span>
              </li>
              <li>
                <b>3. Solana enforces</b>
                <span>The Squads multisig refuses anything past the limits, even from a hacked agent.</span>
              </li>
            </ol>

            <CommitteeDemo />
          </div>
        </section>

        <Lineup />
        <WhoFor />
        <Examples />
        <Handoff />
        <ProposalMap />
        <Story />
        <Guardrails />
        <section className="sec" style={{ paddingTop: "20px" }}>
          <div className="wrap center">
            <h2 className="h-display rv" style={{ fontSize: "clamp(26px,3vw,36px)" }}>
              Inside the Zorq stack.
            </h2>
            <div className="ints">
              {INTEGRATIONS.map(([name, label, color], index) => (
                <div key={name} className="int" style={{ transitionDelay: `${index * 50}ms` }}>
                  <div className="lg" style={{ background: color }}>
                    {label}
                  </div>
                  {name}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="sec" id="start" style={{ paddingTop: "40px" }}>
          <div className="wrap">
            <div className="wrap-head">
              <h2 className="h-display h2 rv">Run your own committee.</h2>
              <a className="btn btn-pine rv" href="https://github.com/kaverimeshram/Zorq">
                Open on GitHub
              </a>
            </div>
            <div className="host rv">
              <div>
                <h3 className="h3">Four commands. Throwaway Devnet keys.</h3>
                <p style={{ color: "var(--ink2)", lineHeight: "1.6" }}>
                  Clone it, install, and let the setup script create fresh Devnet wallets and your{" "}
                  <span className="mono">.env.local</span>. Add Supabase for persistence and an AI key if you
                  want the agents to use a model; otherwise they run in deterministic mode.
                </p>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <span className="chip">Next.js 15</span>
                  <span className="chip">Supabase</span>
                  <span className="chip">Vitest</span>
                  <span className="chip">pnpm</span>
                </div>
              </div>
              <div className="term" id="term">
                <span className="hat">
                  <span className="m bob">
                    <Icon name="hardhat" />
                  </span>
                </span>
                <Terminal />
              </div>
            </div>
          </div>
        </section>

        <section className="sec" id="faq" style={{ paddingTop: "40px" }}>
          <div className="wrap">
            <div className="faq">
              <div className="faq-head">
                <span className="m bob">
                  <Icon name="risk" />
                </span>
                <h2 className="h-display" style={{ fontSize: "40px" }}>
                  FAQs
                </h2>
              </div>
              <Questions />
            </div>
          </div>
        </section>

        <section className="sec" style={{ paddingTop: "60px" }}>
          <div className="wrap">
            <div className="cta rv" id="cta">
              <span className="slip-m">
                <span className="m bob">
                  <Icon name="treasurer" />
                </span>
              </span>
              <div className="slip" id="slip">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontWeight: 600,
                    color: "var(--ink)",
                  }}
                >
                  <span>zorq · meeting</span>
                  <span>today</span>
                </div>
                <div className="r">
                  <span>proposal</span>
                  <span>SOL · example</span>
                </div>
                <div className="r">
                  <span>risk</span>
                  <span>accept</span>
                </div>
                <div className="r">
                  <span>policy</span>
                  <span>11 / 11</span>
                </div>
                <div className="r">
                  <span>network</span>
                  <span>devnet</span>
                </div>
                <div style={{ height: "26px" }}></div>
                <div className="stamp go">2 / 2 SIGNED</div>
              </div>
              <div>
                <h2 className="h-display">Let the agents work. Keep the keys.</h2>
                <div className="acts">
                  <a className="btn btn-light" href="/try">
                    Try it in 60 seconds
                  </a>
                  <Link className="link" href="/dashboard" prefetch={false}>
                    Open the app
                  </Link>
                </div>
              </div>
              <ul>
                <li>Four agents that research and argue, and never sign.</li>
                <li>11 deterministic rules checked before any vote.</li>
                <li>Wallet signatures or Squads v4 for every approval.</li>
                <li>Solana Devnet only, with a tamper-evident audit trail.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="final">
          <div className="wrap">
            <h2 className="h-display h2 rv">Your call, Chair.</h2>
            <div className="compose-wrap rv" id="compose">
              <div className="peeks">
                <span className="m">
                  <Icon name="scout" />
                </span>
                <span className="m">
                  <Icon name="analyst" />
                </span>
                <span className="m">
                  <Icon name="risk" />
                </span>
                <span className="m">
                  <Icon name="treasurer" />
                </span>
                <span className="m">
                  <Icon name="gate" />
                </span>
              </div>
              <div className="compose">
                <Composer />
                <div className="row">
                  <span className="tools">Example prompt</span>
                  <Link className="btn btn-pine" href="/committee" prefetch={false}>
                    Open Committee Room →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="glow"></div>
        <div className="cols">
          <div>
            <b>Product</b>
            <Link href="/dashboard" prefetch={false}>
              Dashboard
            </Link>
            <a href="/try">Try it</a>
            <a href="#how">How it works</a>
            <a href="#who">Who it&apos;s for</a>
            <a href="#policy">Policy</a>
            <a href="#security">Security</a>
            <a href="#faq">FAQ</a>
          </div>
          <div>
            <b>Project</b>
            <a href="https://github.com/kaverimeshram/Zorq">GitHub</a>
            <a href="https://github.com/kaverimeshram/Zorq#readme">Docs (README)</a>
            <a href="#start">Self-host</a>
          </div>
          <div>
            <b>Built with</b>
            <a href="https://solana.com">Solana Devnet</a>
            <a href="https://squads.so">Squads v4</a>
            <a href="https://www.coingecko.com">CoinGecko</a>
            <a href="https://supabase.com">Supabase</a>
          </div>
        </div>
        <p className="legal">Devnet only. Not investment advice. No real funds move.</p>
        <div className="wordmark" aria-hidden="true">
          z
          <span className="o">
            o<i></i>
            <i></i>
          </span>
          rq
        </div>
      </footer>
    </div>
  );
}
function Examples() {
  return (
    <>
      <section className="sec" style={{ paddingTop: "90px" }}>
        <div className="wrap">
          <h2 className="h-display h2 rv">Six moments in the committee room.</h2>
          <p className="lead">Illustrative scenarios only. All prices, votes and receipts are simulated.</p>
          <div className="cards">
            <article className="ex rv">
              <div className="scene g-scout">
                <div className="screen">
                  <div className="sh">
                    <span className="m">
                      <Icon name="scout" />
                    </span>
                    <div>
                      Trending scan<small>coingecko · /search/trending</small>
                    </div>
                    <span className="pill">
                      <i></i>Scanning
                    </span>
                  </div>
                  <Scan />
                </div>
              </div>
              <div className="meta">
                <div className="tag">
                  <b>@scout</b>⟳ On demand
                </div>
                <h4>Finds what’s moving.</h4>
                <p>
                  Pulls trending and top-market tokens, keeps a snapshot of every number it saw, and flags the
                  ones worth a look.
                </p>
                <div className="foot">
                  <span>Discovers. Can’t trade.</span>
                  <span className="src">
                    <span>CG</span>
                    <span>RPC</span>
                  </span>
                </div>
              </div>
            </article>
            <article className="ex rv d1">
              <div className="scene g-analyst">
                <div className="screen">
                  <div className="sh">
                    <span className="m">
                      <Icon name="analyst" />
                    </span>
                    <div>
                      Research memo<small>30d chart · on-chain mint</small>
                    </div>
                    <span className="pill">
                      <i></i>Writing
                    </span>
                  </div>
                  <div style={{ marginTop: "10px" }} className="memo">
                    <div className="type-line">
                      thesis: liquidity up, spread tight <span className="cite">ev-1</span>
                    </div>
                    <div className="type-line">
                      30d volatility within band <span className="cite">ev-2</span>
                    </div>
                    <div className="type-line">
                      mint verified on devnet <span className="cite">ev-3</span>
                    </div>
                    <div className="type-line">
                      holder data: <b>unavailable</b>, not guessed
                    </div>
                    <div className="type-line">confidence: medium</div>
                  </div>
                </div>
              </div>
              <div className="meta">
                <div className="tag">
                  <b>@analyst</b>→ After Scout flags a token
                </div>
                <h4>Cites every number.</h4>
                <p>
                  Each figure in the memo points to a saved evidence snapshot. Missing data is marked
                  unavailable, never filled in.
                </p>
                <div className="foot">
                  <span>Researches. Can’t approve.</span>
                  <span className="src">
                    <span>CG</span>
                    <span>RPC</span>
                    <span>AI</span>
                  </span>
                </div>
              </div>
            </article>
            <article className="ex rv d2">
              <div className="scene g-risk">
                <div className="screen">
                  <div className="sh">
                    <span className="m">
                      <Icon name="risk" />
                    </span>
                    <div>
                      Challenge<small>reserve · size · staleness</small>
                    </div>
                    <span className="pill">
                      <i></i>Checking
                    </span>
                  </div>
                  <div
                    style={{
                      marginTop: "10px",
                      fontSize: "12.5px",
                      color: "var(--ink2)",
                      lineHeight: "1.7",
                    }}
                  >
                    <div>✓ treasury reserve stays above floor</div>
                    <div>✓ size inside single-trade cap</div>
                    <div>✗ price is 4 minutes old</div>
                    <div className="muted">→ asks for fresh data before voting</div>
                  </div>
                  <div className="stamp">MORE DATA</div>
                </div>
              </div>
              <div className="meta">
                <div className="tag">
                  <b>@risk</b>⚑ On every memo
                </div>
                <h4>Argues the other side.</h4>
                <p>
                  Reads the memo independently and returns accept, reject or request more data. A reject stops
                  the proposal cold.
                </p>
                <div className="foot">
                  <span>Objects. Can’t override.</span>
                  <span className="src">
                    <span>CG</span>
                    <span>RPC</span>
                    <span>AI</span>
                  </span>
                </div>
              </div>
            </article>
            <article className="ex rv">
              <div className="scene g-gate">
                <div className="screen">
                  <div className="sh">
                    <span className="m">
                      <Icon name="gate" />
                    </span>
                    <div>
                      Policy gate<small>deterministic · no LLM</small>
                    </div>
                    <span className="pill">
                      <i></i>Evaluating
                    </span>
                  </div>
                  <RulePreview />
                </div>
              </div>
              <div className="meta">
                <div className="tag">
                  <b>policy</b>⚙ Before any vote
                </div>
                <h4>Checks the rules in code.</h4>
                <p>
                  Network, mint, route, size, exposure, reserve, daily limit, slippage and freshness. Any
                  failure blocks the trade.
                </p>
                <div className="foot">
                  <span>Decides what’s allowed.</span>
                  <span className="src">
                    <span>TS</span>
                  </span>
                </div>
              </div>
            </article>
            <article className="ex rv d1">
              <div className="scene g-chair">
                <div className="screen">
                  <div className="sh">
                    <span className="m">
                      <Icon name="chair" />
                    </span>
                    <div>
                      Approval request
                      <small>above Chair limit · 2 needed</small>
                    </div>
                    <span className="pill">
                      <i></i>Waiting
                    </span>
                  </div>
                  <Quorum />
                </div>
              </div>
              <div className="meta">
                <div className="tag">
                  <b>@chair</b>✎ When policy asks for humans
                </div>
                <h4>Signs with a wallet.</h4>
                <p>
                  Each vote is an Ed25519 signature over the exact request, with a one-time nonce.
                  Re-deliberation throws old votes away.
                </p>
                <div className="foot">
                  <span>Authorizes.</span>
                  <span className="src">
                    <span>PH</span>
                    <span>SF</span>
                    <span>SQ</span>
                  </span>
                </div>
              </div>
            </article>
            <article className="ex rv d2">
              <div className="scene g-treas">
                <div
                  className="screen"
                  style={{
                    background: "transparent",
                    boxShadow: "none",
                    padding: 0,
                  }}
                >
                  <div className="receipt">
                    <div
                      style={{
                        textAlign: "center",
                        fontWeight: 600,
                        color: "var(--ink)",
                      }}
                    >
                      ZORQ · DEVNET RECEIPT
                    </div>
                    <div className="r">
                      <span>route</span>
                      <b>devnet-test-escrow</b>
                    </div>
                    <div className="r">
                      <span>simulated</span>
                      <b>ok</b>
                    </div>
                    <div className="r">
                      <span>signatures</span>
                      <b>2 / 2</b>
                    </div>
                    <div className="r">
                      <span>status</span>
                      <b>confirmed on-chain</b>
                    </div>
                    <div className="r">
                      <span>tx</span>
                      <b>5h3W…example</b>
                    </div>
                    <div
                      style={{
                        textAlign: "center",
                        marginTop: "6px",
                        color: "var(--ink3)",
                      }}
                    >
                      example layout · not a real tx
                    </div>
                  </div>
                </div>
              </div>
              <div className="meta">
                <div className="tag">
                  <b>@treasurer</b>◎ After approval
                </div>
                <h4>Prepares the trade.</h4>
                <p>
                  The executor simulates the approved plan before sending it to Devnet. &quot;Confirmed&quot;
                  means confirmed on-chain.
                </p>
                <div className="foot">
                  <span>Prepares. Cannot sign.</span>
                  <span className="src">
                    <span>SOL</span>
                    <span>SQ</span>
                  </span>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}
const AUDIENCES = [
  {
    title: "DAOs and protocol treasuries",
    body: "Rebalance without a governance vote for every $50 trade. The cap is set once, by the signers.",
  },
  {
    title: "Crypto startups",
    body: "Put part of the runway to work with research on every trade and founders signing anything big.",
  },
  {
    title: "Funds and investment clubs",
    body: "Every idea gets a memo, a devil's advocate and a signature trail you can show your LPs.",
  },
] as const;

const COMPARE = [
  ["Can the agent drain the treasury?", "Yes, it holds the key", "No agent", "No. Squads caps it on-chain"],
  [
    "Research behind every trade",
    "A signal, no memo",
    "Whatever you do by hand",
    "Analyst memo plus a Risk challenge, with CoinGecko data",
  ],
  ["Small trades without a meeting", "Yes", "No", "Yes, inside the daily cap"],
  ["Big trades need humans", "No", "Yes", "Yes: one or two signers, by size"],
  ["Audit trail", "Bot logs", "Squads history", "Hash-chained audit log plus on-chain receipts"],
] as const;

function WhoFor() {
  return (
    <section className="sec" id="who" style={{ paddingTop: "40px" }}>
      <div className="wrap">
        <h2 className="h-display h2 rv">Built for teams that hold crypto together.</h2>
        <p className="lead rv d1" style={{ maxWidth: "640px" }}>
          If your treasury sits in a Squads multisig, Zorq gives it an analyst desk that never sleeps and a
          spending limit it can&apos;t argue with.
        </p>
        <div className="aud">
          {AUDIENCES.map((a, i) => (
            <div key={a.title} className={`rv d${i}`}>
              <b>{a.title}</b>
              <p>{a.body}</p>
            </div>
          ))}
        </div>
        <div className="cmp rv" role="region" aria-label="Zorq compared with the alternatives" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th></th>
                <th>Trading bot with a hot wallet</th>
                <th>Manual multisig</th>
                <th className="us">Zorq</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map(([q, bot, manual, zorq]) => (
                <tr key={q}>
                  <th scope="row">{q}</th>
                  <td>{bot}</td>
                  <td>{manual}</td>
                  <td className="us">{zorq}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
function Lineup() {
  return (
    <>
      <section className="lineup" id="committee">
        <div className="wrap">
          <p className="rv">Four agents. Two signing roles. No agent can sign.</p>
          <div className="crew rv d1">
            <div className="mate" tabIndex={0}>
              <span className="tip">Finds trending tokens on CoinGecko</span>
              <span className="m">
                <Icon name="scout" />
              </span>
              <span className="pebble"></span>
              <small>Scout</small>
            </div>
            <div className="mate" tabIndex={0}>
              <span className="tip">Writes the evidence-backed memo</span>
              <span className="m">
                <Icon name="analyst" />
              </span>
              <span className="pebble"></span>
              <small>Analyst</small>
            </div>
            <div className="mate" tabIndex={0}>
              <span className="tip">Argues the other side</span>
              <span className="m">
                <Icon name="risk" />
              </span>
              <span className="pebble"></span>
              <small>Risk</small>
            </div>
            <div className="mate" tabIndex={0}>
              <span className="tip">Sizes the trade, builds the transaction</span>
              <span className="m">
                <Icon name="treasurer" />
              </span>
              <span className="pebble"></span>
              <small>Treasurer</small>
            </div>
            <div className="mate" tabIndex={0}>
              <span className="tip">11 rules in code, no AI involved</span>
              <span className="m">
                <Icon name="gate" />
              </span>
              <span className="pebble"></span>
              <small>Policy gate</small>
            </div>
            <div className="mate" tabIndex={0}>
              <span className="tip">Approves mid-size trades with a wallet signature</span>
              <span className="m">
                <Icon name="chair" />
              </span>
              <span className="pebble"></span>
              <small>Chair</small>
            </div>
            <div className="mate" tabIndex={0}>
              <span className="tip">Second signature above the Chair limit</span>
              <span className="m">
                <Icon name="signer" />
              </span>
              <span className="pebble"></span>
              <small>Signer</small>
            </div>
            <div className="mate" tabIndex={0}>
              <span className="tip">Squads v4 multisig vault</span>
              <span className="m">
                <Icon name="squads" />
              </span>
              <span className="pebble"></span>
              <small>Squads</small>
            </div>
            <div className="mate" tabIndex={0}>
              <span className="tip">Every step, hashed and chained</span>
              <span className="m">
                <Icon name="audit" />
              </span>
              <span className="pebble"></span>
              <small>Audit</small>
            </div>
          </div>

          <div className="tiles">
            <div className="tile rv">
              <div className="art">
                <span className="peek">
                  <span className="m">
                    <Icon name="analyst" />
                  </span>
                </span>
                <span className="peek">
                  <span className="m" style={{ width: "70px", height: "70px" }}>
                    <Icon name="risk" />
                  </span>
                </span>
                <span className="peek">
                  <span className="m">
                    <Icon name="scout" />
                  </span>
                </span>
              </div>
              <h3>Agents that disagree.</h3>
              <p>Risk is built to push back on Analyst.</p>
            </div>
            <div className="tile rv d1">
              <div className="art">
                <span className="peek">
                  <span className="m" style={{ width: "76px", height: "76px" }}>
                    <Icon name="gate" />
                  </span>
                </span>
                <span className="peek">
                  <span className="chip">MAX_TRADE_SIZE_USD ✓</span>
                </span>
              </div>
              <h3>Rules in code.</h3>
              <p>Policy never asks an LLM.</p>
            </div>
            <div className="tile rv d2">
              <div className="art">
                <span className="peek">
                  <span className="m">
                    <Icon name="chair" />
                  </span>
                </span>
                <span className="peek">
                  <span className="m" style={{ width: "70px", height: "70px" }}>
                    <Icon name="squads" />
                  </span>
                </span>
                <span className="peek">
                  <span className="m">
                    <Icon name="signer" />
                  </span>
                </span>
              </div>
              <h3>Humans who sign.</h3>
              <p>Ed25519 wallets or Squads multisig.</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
function Guardrails() {
  return (
    <>
      <section className="sec" id="policy">
        <div className="wrap">
          <div className="policy">
            <div>
              <h2 className="h-display h2 rv">
                Rules in code,
                <br />
                not in prompts.
              </h2>
              <p className="lead rv d1">
                The policy engine is plain TypeScript. It reads the Treasurer’s plan, checks 11 hard rules and
                decides how many humans have to sign. No model can talk its way past it.
              </p>
              <div className="tiers">
                <div className="tier rv">
                  <span className="amt">≤ ${LIMITS.smallAutoLimitUsd}</span>
                  <div>
                    <b>Small · agent alone</b>
                    <small>
                      The agent can trade on its own through a Squads spending limit that resets daily. Solana
                      refuses anything over it.
                    </small>
                  </div>
                </div>
                <div className="tier rv d1">
                  <span className="amt">≤ ${LIMITS.mediumChairLimitUsd}</span>
                  <div>
                    <b>Medium · Chair signs</b>
                    <small>One verified Chair approval and a Squads transaction.</small>
                  </div>
                </div>
                <div className="tier rv d2">
                  <span className="amt">≤ ${LIMITS.maxTradeSizeUsd}</span>
                  <div>
                    <b>Large · second signer</b>
                    <small>Chair and a second signer through Squads v4.</small>
                  </div>
                </div>
              </div>
              <p className="muted rv" style={{ fontSize: "13px", marginTop: "14px" }}>
                Default policy shown. The Chair can publish a new version; each one is kept in the audit log.
              </p>
            </div>
            <PolicyDemo />
          </div>
        </div>
      </section>

      <section className="sec" id="security" style={{ paddingTop: "40px" }}>
        <div className="wrap">
          <div className="wrap-head">
            <div>
              <h2 className="h-display h2 rv">
                Every path runs
                <br />
                through the gate.
              </h2>
              <p className="lead rv d1" style={{ maxWidth: "520px" }}>
                Market data and AI opinions come in from the top. Only the policy engine and verified
                signatures decide what reaches the chain.
              </p>
            </div>
          </div>
          <Flow />
          <div className="feat">
            <div className="rv">
              <b>Body-bound signatures</b>
              <p>Each write is signed over action, committee, target, time, nonce and a hash of the body.</p>
            </div>
            <div className="rv d1">
              <b>No replays</b>
              <p>Nonces are single-use, and requests older than five minutes are refused.</p>
            </div>
            <div className="rv d2">
              <b>Roles, not trust</b>
              <p>Chair, Signer and Observer. Agents have no role that can approve.</p>
            </div>
            <div className="rv">
              <b>Simulate, then broadcast</b>
              <p>Every transaction is simulated on Devnet before it is sent.</p>
            </div>
            <div className="rv d1">
              <b>Devnet only</b>
              <p>Network, RPC and program IDs are checked. Mainnet is rejected.</p>
            </div>
            <div className="rv d2">
              <b>Server-only keys</b>
              <p>Executor keys and service keys never reach the browser or the logs.</p>
            </div>
            <div className="rv">
              <b>Honest data</b>
              <p>Missing numbers say unavailable. Nothing is zeroed or guessed.</p>
            </div>
            <div className="rv d1">
              <b>Stale votes die</b>
              <p>If the agents re-deliberate, earlier votes and approvals are thrown out.</p>
            </div>
            <div className="rv d2">
              <b>Tamper-evident audit</b>
              <p>Every step is hashed into a chain you can read back.</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
