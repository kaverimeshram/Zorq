"use client";

import { useState } from "react";
import { AGENTS, RULES } from "./examples";
import { Icon } from "./Icons";
import { useSequence } from "./Motion";

const messages = [
  ["scout", "SOL is trending and on the approved list. Opened an opportunity with 3 evidence snapshots."],
  [
    "analyst",
    <>
      Liquidity and 30d volatility look fine <span className="cite">ev-1</span>
      <span className="cite">ev-2</span>. Holder data unavailable, so confidence is medium.
    </>,
  ],
  ["risk", "Reserve stays above the floor and the price is fresh. ACCEPT, with a smaller size."],
  ["treasurer", "Plan: $60 test USDC → SOL via devnet-test-escrow. Sent to the policy gate."],
] as const;

const perches = [
  { left: "3%", top: -52 },
  { left: "30%", top: -46 },
  { right: "24%", top: -50 },
  { right: -34, top: "38%" },
  { left: -78, bottom: "14%" },
];

const summary = [...RULES.slice(0, 7), `+${RULES.length - 7} more`];

function Checks({ rules, passed }: { rules: readonly string[]; passed: number }) {
  return rules.map((name, i) => (
    <div key={name} className={`rule ${i < passed ? "ok" : i === passed ? "spin" : ""}`}>
      <span className="ck" />
      {name}
    </div>
  ));
}

export function CommitteeDemo() {
  const [approved, setApproved] = useState(false);
  const ticksPerMessage = 8;
  const policyStart = messages.length * ticksPerMessage;
  const { ref, step, restart } = useSequence(policyStart + summary.length, 250, false);
  const passed = step - policyStart;
  const ready = passed >= summary.length;
  const speaker = passed < 0 ? Math.floor(step / ticksPerMessage) : messages.length;

  function advance() {
    if (approved) restart();
    setApproved(!approved);
  }

  return (
    <div ref={ref} className="stage settle" id="meeting" style={{ animationDelay: ".55s" }}>
      {[...messages.map(([key]) => key), "gate"].map((key, i) => (
        <span key={key} className="perch" style={perches[i]}>
          <span className={`m ${speaker === i && !ready ? "hop" : "bob"} d${i}`}>
            <Icon name={key} />
          </span>
        </span>
      ))}
      <div className="win">
        <div className="win-top">
          <i />
          <i />
          <i />
          <div className="search">Committee Room · example meeting</div>
        </div>
        <div className="win-body">
          <aside className="side" aria-hidden="true">
            <h6>Committee</h6>
            {["Dashboard", "Committee Room", "Opportunities", "Treasury", "Governance", "Audit log"].map(
              (label, i) => (
                <span key={label} className={i === 1 ? "item on" : "item"}>
                  {label}
                </span>
              ),
            )}
            <h6>Agents</h6>
            {messages.map(([key]) => (
              <span className="item" key={key}>
                <span className="m">
                  <Icon name={key} />
                </span>
                {AGENTS[key].name}
              </span>
            ))}
          </aside>
          <div className="feed">
            <div className="feed-h">
              # proposal · SOL allocation{" "}
              <span className="pill" style={{ marginLeft: "auto" }}>
                simulation
              </span>
            </div>
            {messages.slice(0, speaker + 1).map(([key, text], i) => (
              <div key={key} className="msg in">
                <span className="m">
                  <Icon name={key} />
                </span>
                <div>
                  <b>{AGENTS[key].name}</b>
                  <span className="t">agent</span>
                  <p>{step < ticksPerMessage * i + 3 ? <span className="caret" /> : text}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="panel">
            <h5>
              Policy gate <span className="chip">{RULES.length} rules</span>
            </h5>
            <div>
              <Checks rules={summary} passed={passed} />
            </div>
            <div className={ready ? "verdict go" : "verdict"} role="status">
              {approved
                ? "Demo approved · no wallet used"
                : ready
                  ? "Chair approval required · $60"
                  : passed < 0
                    ? "Waiting for the agents…"
                    : "Checking policy…"}
            </div>
            <button
              type="button"
              disabled={!ready}
              className={`btn sign ${approved ? "btn-pine" : ready ? "btn-dark pulse" : "btn-dark"}`}
              onClick={advance}
            >
              {approved ? "Replay demo" : "Simulate Chair approval"}
            </button>
          </div>
        </div>
      </div>
      <div className="status mono">
        <span className="dot live" />
        Solana Devnet · example policy · {approved ? "ready to simulate" : "0 signatures"}
      </div>
    </div>
  );
}

export function PolicyDemo() {
  const { ref, step } = useSequence(RULES.length + 17, 240);
  const done = step >= RULES.length;
  return (
    <div className="evalr rv d1" ref={ref}>
      <div className="hd">
        Evaluate · buy SOL with test USDC<span className="chip">$60.00 · example</span>
      </div>
      <div className="bd">
        <Checks rules={RULES} passed={step} />
      </div>
      <div className={done ? "out done" : "out"}>
        Decision<span className="mono">{done ? "REQUIRES_HUMAN_APPROVAL" : "evaluating…"}</span>
      </div>
      <div className={done ? "stamp go" : "stamp"}>CHAIR NEEDED</div>
    </div>
  );
}

export function RulePreview() {
  const { ref, step } = useSequence(18, 220);
  return (
    <div ref={ref} className="minirules">
      <Checks rules={RULES.slice(0, 7)} passed={step} />
    </div>
  );
}

const tokens = [
  ["SOL", "+4.2%"],
  ["JUP", "+7.9%"],
  ["BONK", "+12.1%"],
  ["PYTH", "+3.4%"],
  ["RAY", "+5.0%"],
] as const;
export function Scan() {
  const { ref, step } = useSequence(tokens.length - 1, 900);
  return (
    <div ref={ref} className="scanlist">
      {tokens.map(([token, change], i) => (
        <div key={token} className={step === i ? "scan-row hot" : "scan-row"}>
          {token}
          <span>
            24h <em>{change}</em>
          </span>
        </div>
      ))}
    </div>
  );
}

export function Quorum() {
  const { ref, step } = useSequence(4, 1100);
  return (
    <div ref={ref}>
      {["Chair", "Signer"].map((name, i) => (
        <div key={name} className={step > i ? "sig ok" : "sig"}>
          <span className="av">{name[0]}</span>
          {name}
          <span className="mono">{step > i ? "signed · nonce ✓" : "ed25519 · …"}</span>
        </div>
      ))}
      <div className="quorum">
        <i style={{ width: `${Math.min(2, step) * 50}%` }} />
      </div>
    </div>
  );
}
