"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { AlertTriangle, Play, PlusCircle, RefreshCw, Search } from "lucide-react";
import { StatusBadge } from "@/components/committee/StatusBadge";
import { signCommitteeActionHeaders } from "@/lib/auth/client-sign";
import {
  RunCommitteeWorkflowBodySchema,
  ScanOpportunitiesBodySchema,
} from "@/lib/schemas/request-schemas";
import type { Opportunity } from "@/types/domain";

interface OpportunitiesClientProps {
  committeeId?: string;
  initialOpportunities: Opportunity[];
  dataSource: "supabase" | "unseeded_db" | "unconfigured_preview";
}

function fmtUsd(value: number | null): string {
  if (value === null) return "Unavailable";
  if (value > 0 && value < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtPct(value: number | null): string {
  if (value === null) return "Unavailable";
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

export function OpportunitiesClient({
  committeeId,
  initialOpportunities,
  dataSource,
}: OpportunitiesClientProps) {
  const { publicKey, signMessage } = useWallet();
  const effectiveCommitteeId =
    committeeId ??
    initialOpportunities[0]?.committeeId ??
    "11111111-1111-4111-8111-111111111111";
  const [opportunities, setOpportunities] = useState<Opportunity[]>(initialOpportunities);
  const [maxCandidates, setMaxCandidates] = useState(3);
  const [scanning, setScanning] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  // Manual submission fields (for testing any CoinGecko ID cleanly)
  const [manualId, setManualId] = useState("solana");
  const [manualMint, setManualMint] = useState("So11111111111111111111111111111111111111112");
  const [manualSymbol, setManualSymbol] = useState("SOL");
  const [manualName, setManualName] = useState("Solana");
  const [manualAmountUsd, setManualAmountUsd] = useState("20");
  const [manualReason, setManualReason] = useState(
    "Evaluate core Solana treasury exposure based on CoinGecko spot, volume, and 30d drawdown."
  );
  const [submittingManual, setSubmittingManual] = useState(false);

  // Live CoinGecko Search & Discovered Table Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [searchingCg, setSearchingCg] = useState(false);
  const [searchResults, setSearchResults] = useState<
    Array<{ id: string; symbol: string; name: string; market_cap_rank?: number | null }>
  >([]);
  const [tableFilter, setTableFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  async function handleCoinGeckoSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchingCg(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/market/search?q=${encodeURIComponent(searchQuery.trim())}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        coins?: Array<{ id: string; symbol: string; name: string; market_cap_rank?: number | null }>;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? "CoinGecko search failed");
      setSearchResults((json.coins ?? []).slice(0, 6));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "CoinGecko search failed");
    } finally {
      setSearchingCg(false);
    }
  }

  const filteredOpportunities = opportunities.filter((opp) => {
    if (statusFilter !== "all" && opp.dataStatus !== statusFilter) return false;
    if (!tableFilter.trim()) return true;
    const q = tableFilter.trim().toLowerCase();
    return (
      opp.tokenSymbol.toLowerCase().includes(q) ||
      opp.tokenName.toLowerCase().includes(q) ||
      opp.coingeckoId.toLowerCase().includes(q) ||
      opp.signalType.toLowerCase().includes(q)
    );
  });

  async function refreshOpportunities() {
    const res = await fetch("/api/opportunities", { cache: "no-store" });
    if (!res.ok) throw new Error("Failed to refresh opportunities list");
    const json = (await res.json()) as { opportunities: Opportunity[] };
    setOpportunities(json.opportunities);
  }

  async function handleScanMarket(promoteTop: boolean) {
    setScanning(true);
    setErrorMsg(null);
    setStatusNote(null);
    try {
      if (promoteTop) {
        const preflight = RunCommitteeWorkflowBodySchema.safeParse({
          maxCandidates,
          proposedAmountUsd: 20,
          forceRefresh: true,
        });
        if (!preflight.success) {
          throw new Error(preflight.error.issues[0]?.message ?? "Invalid workflow parameters.");
        }
        const bodyStr = JSON.stringify(preflight.data);
        const headers = await signCommitteeActionHeaders({
          publicKey,
          signMessage,
          committeeId: effectiveCommitteeId,
          action: "RUN_WORKFLOW",
          targetId: effectiveCommitteeId,
          rawBody: bodyStr,
        });
        const res = await fetch("/api/committee/workflow", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: bodyStr,
        });
        const body = (await res.json()) as {
          proposal?: { id: string; tokenSymbol: string; status: string };
          error?: { message?: string };
        };
        if (!res.ok || !body.proposal) {
          throw new Error(body.error?.message ?? "Committee workflow failed");
        }
        await refreshOpportunities();
        setStatusNote(
          `Scout + Full Committee Workflow completed for ${body.proposal.tokenSymbol} (${body.proposal.status}). Open Committee Room or Proposal ${body.proposal.id.slice(0, 8)} to inspect.`
        );
      } else {
        const preflight = ScanOpportunitiesBodySchema.safeParse({
          maxCandidates,
          promoteTopCandidate: false,
        });
        if (!preflight.success) {
          throw new Error(preflight.error.issues[0]?.message ?? "Invalid scan parameters.");
        }
        const bodyStr = JSON.stringify(preflight.data);
        const headers = await signCommitteeActionHeaders({
          publicKey,
          signMessage,
          committeeId: effectiveCommitteeId,
          action: "SCAN_OPPORTUNITIES",
          targetId: effectiveCommitteeId,
          rawBody: bodyStr,
        });
        const res = await fetch("/api/opportunities/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: bodyStr,
        });
        const body = (await res.json()) as {
          opportunities?: Opportunity[];
          fetchedAt?: string;
          error?: { message?: string };
        };
        if (!res.ok) {
          throw new Error(body.error?.message ?? "CoinGecko scan failed");
        }
        await refreshOpportunities();
        setStatusNote(
          `Scout persisted ${body.opportunities?.length ?? 0} CoinGecko opportunities at ${body.fetchedAt ?? "now"}.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  }

  async function handlePromoteAndDeliberate(opp: Opportunity) {
    setPromotingId(opp.id);
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const bodyStr = JSON.stringify({
        opportunityId: opp.id,
        proposedAmountUsd: opp.suggestedAmountUsd,
      });
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId: effectiveCommitteeId,
        action: "RUN_WORKFLOW",
        targetId: effectiveCommitteeId,
        rawBody: bodyStr,
      });
      const res = await fetch("/api/committee/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const body = (await res.json()) as {
        proposal?: { id: string; tokenSymbol: string; status: string };
        error?: { message?: string };
      };
      if (!res.ok || !body.proposal) {
        throw new Error(body.error?.message ?? "Workflow deliberation failed");
      }
      setStatusNote(
        `Proposal ${body.proposal.id.slice(0, 8)} (${body.proposal.tokenSymbol}) deliberated -> status: ${body.proposal.status}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run workflow");
    } finally {
      setPromotingId(null);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingManual(true);
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const amount = Number(manualAmountUsd);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Proposed allocation USD must be a positive number.");
      }
      const preflight = RunCommitteeWorkflowBodySchema.safeParse({
        coingeckoId: manualId.trim(),
        ...(manualMint.trim() ? { tokenAddress: manualMint.trim() } : {}),
        tokenSymbol: manualSymbol.trim().toUpperCase(),
        tokenName: manualName.trim(),
        proposedAmountUsd: amount,
        discoveryReason: manualReason.trim(),
      });
      if (!preflight.success) {
        const issue = preflight.error.issues[0];
        throw new Error(
          `${issue?.path.join(".") || "proposal"}: ${issue?.message ?? "Invalid proposal input"}`
        );
      }
      const bodyStr = JSON.stringify(preflight.data);
      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId: effectiveCommitteeId,
        action: "RUN_WORKFLOW",
        targetId: effectiveCommitteeId,
        rawBody: bodyStr,
      });
      const res = await fetch("/api/committee/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyStr,
      });
      const body = (await res.json()) as {
        proposal?: { id: string; tokenSymbol: string; status: string };
        error?: { message?: string };
      };
      if (!res.ok || !body.proposal) {
        throw new Error(body.error?.message ?? "Failed to run proposal workflow");
      }
      setStatusNote(
        `Proposal ${body.proposal.id.slice(0, 8)} (${body.proposal.tokenSymbol}, $${amount.toFixed(
          2
        )}) completed deliberation -> ${body.proposal.status}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmittingManual(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">Market Opportunities</h1>
          <p className="mt-1 text-sm text-slate-400">
            Live CoinGecko discovery feed run server-side by the Scout Agent ({dataSource}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-1.5 text-xs text-slate-300">
            <span>Max</span>
            <select
              value={maxCandidates}
              onChange={(e) => setMaxCandidates(Number(e.target.value))}
              className="bg-transparent font-mono text-slate-100 focus:outline-none"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n} className="bg-slate-900">
                  {n}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            disabled={scanning}
            onClick={() => handleScanMarket(false)}
            className="inline-flex items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
          >
            <Search className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{scanning ? "Scanning CoinGecko..." : "Scan CoinGecko (Scout)"}</span>
          </button>

          <button
            type="button"
            disabled={scanning}
            onClick={() => handleScanMarket(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Scan &amp; Run Full Committee</span>
          </button>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <div>
            <p className="font-semibold">Market Scan / Workflow Error</p>
            <p className="mt-0.5">{errorMsg}</p>
          </div>
        </div>
      ) : null}

      {statusNote ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <span>{statusNote}</span>
          <Link href="/committee" className="font-semibold text-sky-300 underline hover:text-sky-200">
            Inspect in Committee Room →
          </Link>
        </div>
      ) : null}

      {/* Live CoinGecko Token Search */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Search Live CoinGecko Token Directory
            </h2>
            <p className="mt-0.5 text-slate-400">
              Search CoinGecko IDs and click a result to populate manual committee evaluation.
            </p>
          </div>
          <form onSubmit={handleCoinGeckoSearch} className="flex items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g. jupiter, bonk, pyth"
              className="rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-1.5 text-slate-100 placeholder-slate-500"
            />
            <button
              type="submit"
              disabled={searchingCg}
              className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
            >
              {searchingCg ? "Searching..." : "Search CoinGecko"}
            </button>
          </form>
        </div>
        {searchResults.length > 0 ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {searchResults.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setManualId(c.id);
                  setManualSymbol(c.symbol.toUpperCase());
                  setManualName(c.name);
                  setManualMint("");
                }}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0d1322] px-3 py-2 text-left hover:border-sky-500/40"
              >
                <div>
                  <span className="font-semibold text-slate-100">{c.symbol.toUpperCase()}</span>{" "}
                  <span className="text-slate-400">({c.name})</span>
                  <div className="font-mono text-[10px] text-slate-500">{c.id}</div>
                </div>
                <span className="font-mono text-[10px] text-sky-300">
                  {c.market_cap_rank ? `#${c.market_cap_rank}` : "Select"}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {/* Direct CoinGecko Proposal Submission */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Submit Token Directly to Committee Workflow
          </h2>
          <span className="font-mono text-[11px] text-slate-400">
            Non-executing Milestone 2 evaluation
          </span>
        </div>

        <form onSubmit={handleManualSubmit} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block text-xs">
            <span className="text-slate-400">CoinGecko ID</span>
            <input
              type="text"
              required
              value={manualId}
              onChange={(e) => setManualId(e.target.value)}
              placeholder="solana"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-2 font-mono text-slate-100"
            />
          </label>
          <label className="block text-xs">
            <span className="text-slate-400">Symbol</span>
            <input
              type="text"
              required
              value={manualSymbol}
              onChange={(e) => setManualSymbol(e.target.value)}
              placeholder="SOL"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-2 font-mono text-slate-100"
            />
          </label>
          <label className="block text-xs">
            <span className="text-slate-400">Token Name</span>
            <input
              type="text"
              required
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Solana"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-2 text-slate-100"
            />
          </label>
          <label className="block text-xs">
            <span className="text-slate-400">Proposed USD</span>
            <input
              type="number"
              min="1"
              step="0.01"
              required
              value={manualAmountUsd}
              onChange={(e) => setManualAmountUsd(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-2 font-mono text-slate-100"
            />
          </label>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={submittingManual}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
            >
              <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{submittingManual ? "Running Agents..." : "Run Committee"}</span>
            </button>
          </div>
          <label className="block text-xs sm:col-span-2 lg:col-span-2">
            <span className="text-slate-400">Solana Mint (Optional)</span>
            <input
              type="text"
              value={manualMint}
              onChange={(e) => setManualMint(e.target.value)}
              placeholder="Base58 SPL Mint (blank = unavailable)"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-2 font-mono text-slate-200"
            />
          </label>
          <label className="block text-xs sm:col-span-2 lg:col-span-3">
            <span className="text-slate-400">Discovery Context</span>
            <input
              type="text"
              required
              minLength={10}
              value={manualReason}
              onChange={(e) => setManualReason(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1322] px-3 py-2 text-slate-200"
            />
          </label>
        </form>
      </section>

      {/* Persisted Opportunities Table */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-100">
            Discovered CoinGecko Opportunities ({filteredOpportunities.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              placeholder="Filter symbol or signal..."
              className="rounded-lg border border-slate-700 bg-[#0d1322] px-2.5 py-1 text-slate-100 placeholder-slate-500"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by data freshness status"
              className="rounded-lg border border-slate-700 bg-[#0d1322] px-2.5 py-1 text-slate-100"
            >
              <option value="all">All Statuses</option>
              <option value="available">Available</option>
              <option value="stale">Stale</option>
              <option value="unavailable">Unavailable</option>
            </select>
            <button
              type="button"
              onClick={() => refreshOpportunities().catch((e) => setErrorMsg(String(e)))}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Reload</span>
            </button>
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="CoinGecko Opportunities Table" className="table-scroll-region mt-4">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th scope="col" className="py-2.5 pr-4 font-medium">Asset</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Signal &amp; Score</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Spot Price</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">24h Move</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">24h Volume / MCap</th>
                <th scope="col" className="py-2.5 pr-4 font-medium">Status</th>
                <th scope="col" className="py-2.5 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredOpportunities.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No CoinGecko opportunities persisted yet or matching your filter. Click{" "}
                    <strong className="text-slate-200">Scan CoinGecko (Scout)</strong> above to fetch live market listings.
                  </td>
                </tr>
              ) : (
                filteredOpportunities.map((opp) => (
                  <tr key={opp.id} className="border-b border-slate-800/60 text-slate-200 align-top">
                    <th scope="row" className="py-3 pr-4 font-normal">
                      <div className="font-semibold text-slate-100">
                        {opp.tokenSymbol} <span className="text-slate-400">({opp.tokenName})</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        cg:{opp.coingeckoId} · {opp.tokenAddress ? opp.tokenAddress.slice(0, 10) + "..." : "mint: unavailable"}
                      </div>
                      <p className="mt-1 max-w-md text-[11px] leading-relaxed text-slate-400">
                        {opp.discoveryReason}
                      </p>
                    </th>
                    <td className="py-3 pr-4 font-mono">
                      <div className="text-slate-200">{opp.signalType}</div>
                      <div className="text-sky-300">{opp.discoveryScore.toFixed(1)} / 100</div>
                    </td>
                    <td className="py-3 pr-4 font-mono">{fmtUsd(opp.marketSnapshot.priceUsd)}</td>
                    <td
                      className={`py-3 pr-4 font-mono ${
                        opp.marketSnapshot.priceChange24hPct === null
                          ? "text-slate-400"
                          : opp.marketSnapshot.priceChange24hPct >= 0
                            ? "text-emerald-300"
                            : "text-rose-300"
                      }`}
                    >
                      {fmtPct(opp.marketSnapshot.priceChange24hPct)}
                    </td>
                    <td className="py-3 pr-4 font-mono text-[11px]">
                      <div>Vol: {fmtUsd(opp.marketSnapshot.volume24hUsd)}</div>
                      <div className="text-slate-400">MCap: {fmtUsd(opp.marketSnapshot.marketCapUsd)}</div>
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge value={opp.dataStatus} />
                      <div className="mt-1 font-mono text-[10px] text-slate-500">
                        {new Date(opp.observedAt).toISOString().slice(11, 19)}Z
                      </div>
                    </td>
                    <td className="py-3">
                      <button
                        type="button"
                        disabled={promotingId === opp.id}
                        onClick={() => handlePromoteAndDeliberate(opp)}
                        className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
                      >
                        {promotingId === opp.id ? "Deliberating..." : "Promote & Deliberate"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
