"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { COMMANDS, COMPOSE, FAQ } from "./examples";

const preference = "(prefers-reduced-motion: reduce)";
function subscribe(notify: () => void) {
  const query = window.matchMedia(preference);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

export function useReducedMotion() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(preference).matches,
    () => false,
  );
}

export function LandingEffects() {
  useEffect(() => {
    const header = document.querySelector(".landing .hdr");
    const onScroll = () => header?.classList.toggle("scrolled", window.scrollY > 30);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.1 },
    );
    document.querySelectorAll(".landing :is(.rv, .ints)").forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  return null;
}

// Decorative sequences run only while visible. Reduced motion shows their final state.
export function useSequence(last: number, ms: number, loop = true) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();
  const finished = !loop && index >= last;

  useEffect(() => {
    const target = ref.current;
    if (!target || reduced) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting));
    observer.observe(target);
    return () => observer.disconnect();
  }, [reduced]);

  useEffect(() => {
    if (!visible || reduced || finished) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (loop ? (i + 1) % (last + 1) : Math.min(i + 1, last)));
    }, ms);
    return () => clearInterval(timer);
  }, [visible, reduced, finished, last, ms, loop]);

  return { ref, step: reduced ? last : index, restart: () => setIndex(0) };
}

export function Terminal() {
  const length = COMMANDS.reduce((n, [, line]) => n + line.length, 0);
  const { ref, step } = useSequence(length, 26, false);
  let end = 0;
  return (
    <div ref={ref}>
      {COMMANDS.map(([kind, line]) => {
        const count = Math.max(0, step - end);
        end += line.length;
        return (
          <div className={kind} key={line}>
            {line.slice(0, count)}
          </div>
        );
      })}
      <span className="caret" />
    </div>
  );
}

export function Composer() {
  const { ref, step } = useSequence(COMPOSE.length * 85 - 1, 45);
  const text = COMPOSE[Math.floor(step / 85)] ?? COMPOSE[0];
  return (
    <div ref={ref} className="txt">
      <span className="mention">@committee</span> {text.slice(0, step % 85)}
      <span className="caret" />
    </div>
  );
}

function Question({ question, answer, id }: { question: string; answer: string; id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={open ? "qa open" : "qa"}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {question}
        <span className="pl" />
      </button>
      <div id={id} className="ans" aria-hidden={!open}>
        <div>
          <p>{answer}</p>
        </div>
      </div>
    </div>
  );
}

export function Questions() {
  return (
    <div>
      {FAQ.map(([question, answer], i) => (
        <Question key={question} question={question} answer={answer} id={`faq-${i}`} />
      ))}
    </div>
  );
}
