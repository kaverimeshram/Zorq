"use client";

import { useEffect, useRef, useState } from "react";
import { AGENTS, INPUTS, NODES, OUTPUTS, ROUTES, STEPS } from "./examples";
import { Icon } from "./Icons";
import { useSequence } from "./Motion";

const agents = Object.entries(AGENTS);

export function Handoff() {
  const { ref, step } = useSequence(agents.length - 1, 6000);
  const [selection, setSelection] = useState<number>();
  const current = selection ?? step;
  const [key, agent] = agents[current]!;
  return (
    <section className="sec" style={{ paddingTop: 40 }}>
      <div className="wrap">
        <h2 className="h-display h2 rv">What each agent hands you.</h2>
        <div
          ref={ref}
          className={`tabs rv d1 ${selection !== undefined ? "manual" : ""}`}
          role="group"
          aria-label="Agent handoffs"
        >
          {agents.map(([id, { name }], i) => (
            <button
              key={id}
              type="button"
              className="tab"
              aria-pressed={current === i}
              onClick={() => setSelection(i)}
            >
              <span className="m">
                <Icon name={id} />
              </span>
              {name}
            </button>
          ))}
        </div>
        <div className="handoff" key={key}>
          <div>
            <div className="badge-wrap">
              <span className="lanyard" />
              <div className="badge swap">
                <div className="badge-top">
                  <span>zorq · committee</span>
                  <span>AI AGENT</span>
                </div>
                <div className="badge-mid">
                  <div className="ph">
                    <span className="m bob">
                      <Icon name={key} />
                    </span>
                  </div>
                  <div>
                    <b>@{key}</b>
                    <span className="muted">{agent.role}</span>
                  </div>
                </div>
                <div className="badge-grid">
                  <div>
                    <span>ID</span>
                    <strong>{agent.id}</strong>
                  </div>
                  <div>
                    <span>Network</span>
                    <strong>devnet</strong>
                  </div>
                  <div>
                    <span>Reads</span>
                    <strong>{agent.reads}</strong>
                  </div>
                  <div>
                    <span>Writes</span>
                    <strong>{agent.writes}</strong>
                  </div>
                </div>
                <div className="badge-cant">✕ {agent.can}</div>
                <div className="barcode" />
              </div>
            </div>
            <div className="hand-copy">
              <h3>{agent.title}</h3>
              <p>{agent.text}</p>
              <div className="chips">
                {agent.chips.map((chip) => (
                  <span key={chip} className="chip">
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="thread">
            <div className="win-top">
              <i />
              <i />
              <i />
              <div className="search">Committee Room · @{key}</div>
            </div>
            <div style={{ padding: "12px 16px 0" }} className="muted">
              Example conversation
            </div>
            <div className="thread-body">
              {agent.thread.map(([id, name, text], i) => (
                <div key={text} className="msg in" style={{ animationDelay: `${i * 0.9}s` }}>
                  <span className="m">
                    <Icon name={id} />
                  </span>
                  <div>
                    <b>{name}</b>
                    <span className="t">just now</span>
                    <p>{text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function connector(x: number, y: number) {
  const dx = x - 500,
    dy = y - 320,
    length = Math.hypot(dx, dy);
  const start = 95 / length,
    end = 1 - (y < 320 ? 120 : 40) / length;
  return `M${500 + dx * start} ${320 + dy * start} L${500 + dx * end} ${320 + dy * end}`;
}

export function ProposalMap() {
  const { ref, step } = useSequence(NODES.length - 1, 1400);
  const [hover, setHover] = useState<number>();
  return (
    <section className="sec" style={{ paddingTop: 60 }}>
      <div className="wrap">
        <h2 className="h-display h2 center rv">What’s in a proposal?</h2>
        <div className="anat" ref={ref}>
          <svg className="lines" viewBox="0 0 1000 640" preserveAspectRatio="none" aria-hidden="true">
            {NODES.map(([name, , x, y], i) => (
              <path
                key={name}
                className={(hover ?? step) === i ? "ln-hot on" : "ln"}
                d={connector(x, y)}
              />
            ))}
          </svg>
          <div className="core">
            <div className="eyes">
              <i />
              <i />
            </div>
          </div>
          {NODES.map(([name, text, x, y, icon], i) => (
            <div
              key={name}
              className="node"
              style={{ left: `${x / 10}%`, top: `${y / 6.4}%` }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(undefined)}
            >
              <div className="ic">
                <span className="m">
                  <Icon name={icon.slice(1)} />
                </span>
              </div>
              <b>{name}</b>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Story() {
  const ref = useRef<HTMLElement>(null);
  const [index, setIndex] = useState(-1);
  useEffect(() => {
    const section = ref.current!;
    function update() {
      const distance = Math.max(1, section.offsetHeight - window.innerHeight);
      const progress = -section.getBoundingClientRect().top / distance;
      const intro = 0.06;
      setIndex(
        progress < intro
          ? -1
          : Math.min(STEPS.length - 1, Math.floor(((progress - intro) / (1 - intro)) * STEPS.length)),
      );
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  const step = STEPS[index];
  return (
    <section ref={ref} id="how" className={step && "dark" in step ? "story dark" : "story"}>
      <div className="stick">
        <div className="grid-bg" />
        <div
          className="story-title"
          style={{ opacity: step ? 0 : 1, transform: step ? "scale(1.15)" : "none" }}
        >
          <h2 className="h-display">How it works</h2>
        </div>
        {step && (
          <div className="story-in">
            <div className="story-copy">
              <div className="steps-dots">
                {STEPS.map(({ name }, i) => (
                  <i key={name} className={i === index ? "on" : ""} />
                ))}
                <span>{step.name}</span>
              </div>
              <div className="swap" key={step.name}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
                <div className="ln2">{step.line}</div>
              </div>
            </div>
            <div className="story-art">
              <div
                className="blob"
                style={{ background: step.blob, transform: `rotate(${index * 40}deg)` }}
              />
              <div className="story-card" key={step.name}>
                <div className="step-head">
                  <span className="m">
                    <Icon name={step.m} />
                  </span>
                  Step {index + 1} · {step.name}
                  <span className="pill">example</span>
                </div>
                {step.card.map(([name, value]) => (
                  <div className="row" key={name}>
                    <span>{name}</span>
                    <span>{value}</span>
                  </div>
                ))}
              </div>
              {step.chips.map((label, i) => (
                <span key={label} className="float-chip" id={`fc${i + 1}`}>
                  <span className="dot" />
                  {label}
                </span>
              ))}
              <span className="story-mascot">
                <span className="m hop" key={step.m}>
                  <Icon name={step.m} />
                </span>
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

const endpoints = [INPUTS, OUTPUTS].flatMap((group, row) =>
  group.map(([name, label, color], i) => {
    const x = 100 + (i * 800) / (group.length - 1);
    const path = row ? `M500 210 C500 290, ${x} 260, ${x} 340` : `M${x} 60 C${x} 150, 500 120, 500 200`;
    return { name, label, color, i, row, path, left: `${x / 10}%`, top: `${(row ? 340 : 60) / 4.4}%` };
  }),
);

export function Flow() {
  const { ref, step } = useSequence(ROUTES.length - 1, 2600);
  const [input, output, caption, detail] = ROUTES[step]!;
  const nodes = endpoints.map((node) => ({ ...node, hot: node.i === (node.row ? output : input) }));
  return (
    <div ref={ref} className="flow rv">
      <svg viewBox="0 0 1000 440" preserveAspectRatio="none" aria-hidden="true">
        {nodes.map(({ name, hot, path }) => (
          <path key={name} className={hot ? "p hot" : "p"} d={path} />
        ))}
      </svg>
      <div className="flow-inner">
        {nodes.map(({ name, hot, label, color, left, top }) => (
          <div key={name} className={hot ? "fnode hot" : "fnode"} style={{ left, top }}>
            <span className="ico" style={{ background: color }}>
              {label}
            </span>
            {name}
          </div>
        ))}
        <div className="fnode hub">
          <span className="m">
            <Icon name="gate" />
          </span>
          Policy engine
        </div>
        <div className="hub-read">
          Policy rules · <b>deterministic</b>
          <br />
          no model in the loop
        </div>
      </div>
      <div className="flow-cap">
        {caption}
        <small>{detail}</small>
      </div>
    </div>
  );
}
