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
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">
            Cryptographic Audit Trail
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Append-only SHA-256 hash-chained log across Scout, Analyst, Risk, Treasurer, Policy
            Engine, Human Votes, and Devnet Execution.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold ${
              chainValid
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/50 bg-rose-500/15 text-rose-200"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{chainValid ? "HASH CHAIN VALID" : "HASH CHAIN MISMATCH"}</span>
          </span>

          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs text-slate-200 hover:border-sky-500/40"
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
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by event, actor wallet, proposal UUID, or payload..."
            className="w-full rounded-lg border border-slate-700 bg-[#111827] py-2 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <select
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
          aria-label="Filter by audit event type"
          className="rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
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
        <section className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
          No audit events recorded matching the current filter. Run an opportunity scan or committee
          workflow to generate verifiable audit events.
        </section>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#111827]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-4 py-3 font-medium">Seq</th>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Proposal</th>
                <th className="px-4 py-3 font-medium">Details</th>
                <th className="px-4 py-3 font-medium">SHA-256 Digest</th>
                <th className="px-4 py-3 font-medium">UTC Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 font-mono text-[11px]">
              {filtered.map((ev) => (
                <tr key={ev.id} className="align-top text-slate-200 hover:bg-slate-900/40">
                  <td className="px-4 py-3 text-slate-400">#{ev.sequenceNo}</td>
                  <td className="px-4 py-3">
                    <StatusBadge value={ev.eventType} />
                  </td>
                  <td className="max-w-[140px] truncate px-4 py-3 text-slate-300">{ev.actor}</td>
                  <td className="px-4 py-3">
                    {ev.proposalId ? (
                      <Link
                        href={`/proposals/${ev.proposalId}`}
                        className="text-sky-300 hover:underline"
                      >
                        {ev.proposalId.slice(0, 8)}
                      </Link>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td className="max-w-xs break-all px-4 py-3 text-slate-400">
                    {JSON.stringify(ev.eventData)}
                  </td>
                  <td className="px-4 py-3 text-slate-500">{ev.eventHash.slice(0, 14)}…</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-500">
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
