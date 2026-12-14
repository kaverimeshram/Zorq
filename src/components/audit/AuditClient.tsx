"use client";

import { useState } from "react";
import Link from "next/link";
import { RefreshCw, Search, ShieldCheck } from "lucide-react";
import { StatusBadge } from "@/components/committee/StatusBadge";
import type { AuditEvent } from "@/types/domain";

export function AuditClient({
  initialEvents,
  initialChainValid,
}: {
  initialEvents: AuditEvent[];
  initialChainValid: boolean;
}) {
  const [events, setEvents] = useState<AuditEvent[]>(initialEvents);
  const [chainValid, setChainValid] = useState(initialChainValid);
  const [query, setQuery] = useState("");
  const [eventType, setEventType] = useState("all");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const distinctTypes = Array.from(new Set(events.map((e) => e.eventType))).sort();

  const filtered = events.filter((e) => {
    if (eventType !== "all" && e.eventType !== eventType) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      e.eventType.toLowerCase().includes(q) ||
      e.actor.toLowerCase().includes(q) ||
      (e.proposalId ?? "").toLowerCase().includes(q) ||
      JSON.stringify(e.eventData).toLowerCase().includes(q)
    );
  });

  async function refresh() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/audit?limit=200", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(err.error?.message ?? "Failed to reload audit trail.");
      }
      const json = (await res.json()) as {
        events: AuditEvent[];
        chainValid: boolean;
      };
      setEvents(json.events);
      setChainValid(json.chainValid);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Audit refresh failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="k-h1 text-ink">
            Cryptographic Audit Trail
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            Append-only SHA-256 hash-chained log across Scout, Analyst, Risk, Treasurer, Policy
            Engine, Human Votes, and Devnet Execution.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold ${
              chainValid
                ? "border-positive/40 bg-positive/10 text-positive"
                : "border-danger/50 bg-danger/15 text-danger"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{chainValid ? "HASH CHAIN VALID" : "HASH CHAIN MISMATCH"}</span>
          </span>

          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong k-surface px-3 py-1.5 text-xs text-ink hover:border-ember/40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          {errorMsg}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-3" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by event, actor wallet, proposal UUID, or payload..."
            className="w-full rounded-lg border border-line-strong k-surface py-2 pl-8 pr-3 text-xs text-ink placeholder-ink-3 focus:border-ember focus:outline-none"
          />
        </div>

        <select
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
          aria-label="Filter by audit event type"
          className="rounded-lg border border-line-strong k-surface px-3 py-2 text-xs text-ink focus:border-ember focus:outline-none"
        >
          <option value="all">All Event Types ({events.length})</option>
          {distinctTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <section className="rounded-2xl border border-line k-surface p-8 text-center text-xs text-ink-2">
          No audit events recorded matching the current filter. Run an opportunity scan or committee
          workflow to generate verifiable audit events.
        </section>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line k-surface">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line text-ink-2">
                <th className="px-4 py-3 font-medium">Seq</th>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Proposal</th>
                <th className="px-4 py-3 font-medium">Details</th>
                <th className="px-4 py-3 font-medium">SHA-256 Digest</th>
                <th className="px-4 py-3 font-medium">UTC Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line font-mono text-[11px]">
              {filtered.map((ev) => (
                <tr key={ev.id} className="align-top text-ink hover:bg-sunk">
                  <td className="px-4 py-3 text-ink-2">#{ev.sequenceNo}</td>
                  <td className="px-4 py-3">
                    <StatusBadge value={ev.eventType} />
                  </td>
                  <td className="max-w-[140px] truncate px-4 py-3 text-ink-2">{ev.actor}</td>
                  <td className="px-4 py-3">
                    {ev.proposalId ? (
                      <Link
                        href={`/proposals/${ev.proposalId}`}
                        className="text-ember-ink hover:underline"
                      >
                        {ev.proposalId.slice(0, 8)}
                      </Link>
                    ) : (
                      <span className="text-ink-3">—</span>
                    )}
                  </td>
                  <td className="max-w-xs break-all px-4 py-3 text-ink-2">
                    {JSON.stringify(ev.eventData)}
                  </td>
                  <td className="px-4 py-3 text-ink-3">{ev.eventHash.slice(0, 14)}…</td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink-3">
                    {ev.createdAt.replace("T", " ").slice(0, 19)}Z
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
