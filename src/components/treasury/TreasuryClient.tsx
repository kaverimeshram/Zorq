"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { RefreshCw, Save, ShieldAlert } from "lucide-react";
import { WalletStatusCard } from "@/components/wallet/WalletStatusCard";
import { StatusBadge } from "@/components/committee/StatusBadge";
import { signCommitteeActionHeaders } from "@/lib/auth/client-sign";
import { UpdatePolicyBodySchema } from "@/lib/schemas/request-schemas";
import type {
  Committee,
  Member,
  SquadsMultisigStatus,
  TreasuryPolicy,
  TreasurySnapshot,
} from "@/types/domain";

interface ExposureAsset {
  symbol: string;
  mint: string;
  usdValue: number;
  exposurePct: number | null;
}

interface TreasuryClientProps {
  committee: Committee;
  members: Member[];
  initialPolicy: TreasuryPolicy;
  initialPolicies: TreasuryPolicy[];
  initialSnapshot: TreasurySnapshot;
  initialDailySpentUsd: number;
  initialSquads: SquadsMultisigStatus;
}

export function TreasuryClient({
  committee,
  members,
  initialPolicy,
  initialPolicies,
  initialSnapshot,
  initialDailySpentUsd,
  initialSquads,
}: TreasuryClientProps) {
  const { publicKey, signMessage } = useWallet();
  const [policy, setPolicy] = useState<TreasuryPolicy>(initialPolicy);
  const [policies, setPolicies] = useState<TreasuryPolicy[]>(initialPolicies);
  const [snapshot, setSnapshot] = useState<TreasurySnapshot>(initialSnapshot);
  const [dailySpentUsd, setDailySpentUsd] = useState<number>(initialDailySpentUsd);
  const [squads, setSquads] = useState<SquadsMultisigStatus>(initialSquads);
  const [refreshing, setRefreshing] = useState(false);

  // Editable Policy Draft (requires Chair wallet signature to publish)
  const [maxTradeSizeUsd, setMaxTradeSizeUsd] = useState(String(initialPolicy.maxTradeSizeUsd));
  const [maxSingleTradePct, setMaxSingleTradePct] = useState(
    String(initialPolicy.maxSingleTradePct)
  );
  const [maxTokenExposurePct, setMaxTokenExposurePct] = useState(
    String(initialPolicy.maxTokenExposurePct)
  );
  const [minStablecoinReserveUsd, setMinStablecoinReserveUsd] = useState(
    String(initialPolicy.minStablecoinReserveUsd)
  );
  const [dailySpendingLimitUsd, setDailySpendingLimitUsd] = useState(
    String(initialPolicy.dailySpendingLimitUsd)
  );
  const [smallAutoLimitUsd, setSmallAutoLimitUsd] = useState(
    String(initialPolicy.smallAutoLimitUsd)
  );
  const [mediumChairLimitUsd, setMediumChairLimitUsd] = useState(
    String(initialPolicy.mediumChairLimitUsd)
  );
  const [maxSlippageBps, setMaxSlippageBps] = useState(String(initialPolicy.maxSlippageBps));
  const [maxPriceAgeSeconds, setMaxPriceAgeSeconds] = useState(
    String(initialPolicy.maxPriceAgeSeconds)
  );
  const [minLiquidityUsd, setMinLiquidityUsd] = useState(
    String(initialPolicy.minLiquidityUsd)
  );
  const [approvedRoutesInput, setApprovedRoutesInput] = useState(
    initialPolicy.approvedRoutes.join(", ")
  );
  const [approvedTokensJson, setApprovedTokensJson] = useState(
    JSON.stringify(initialPolicy.approvedTokens, null, 2)
  );
  const [autoExecutionEnabled, setAutoExecutionEnabled] = useState(
    initialPolicy.autoExecutionEnabled
  );
  const [changeReason, setChangeReason] = useState(
    "Routine treasury risk parameter calibration by Chairperson."
  );
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const totalKnownUsd =
    snapshot.multisigVault.totalUsd !== null ||
    snapshot.restrictedExecutionAccount.totalUsd !== null
      ? (snapshot.multisigVault.totalUsd ?? 0) +
        (snapshot.restrictedExecutionAccount.totalUsd ?? 0)
      : null;

  const assetMap = new Map<string, ExposureAsset>();
  for (const tok of [
    ...snapshot.multisigVault.tokens,
    ...snapshot.restrictedExecutionAccount.tokens,
  ]) {
    const prev = assetMap.get(tok.mint);
    const usdValue = (prev?.usdValue ?? 0) + (tok.usdValue ?? 0);
    assetMap.set(tok.mint, {
      symbol: tok.symbol,
      mint: tok.mint,
      usdValue,
      exposurePct:
        totalKnownUsd && totalKnownUsd > 0
          ? Number(((usdValue / totalKnownUsd) * 100).toFixed(2))
          : null,
    });
  }
  const exposureAssets = Array.from(assetMap.values());

  function syncDraftFields(nextPolicy: TreasuryPolicy) {
    setMaxTradeSizeUsd(String(nextPolicy.maxTradeSizeUsd));
    setMaxSingleTradePct(String(nextPolicy.maxSingleTradePct));
    setMaxTokenExposurePct(String(nextPolicy.maxTokenExposurePct));
    setMinStablecoinReserveUsd(String(nextPolicy.minStablecoinReserveUsd));
    setDailySpendingLimitUsd(String(nextPolicy.dailySpendingLimitUsd));
    setSmallAutoLimitUsd(String(nextPolicy.smallAutoLimitUsd));
    setMediumChairLimitUsd(String(nextPolicy.mediumChairLimitUsd));
    setMaxSlippageBps(String(nextPolicy.maxSlippageBps));
    setMaxPriceAgeSeconds(String(nextPolicy.maxPriceAgeSeconds));
    setMinLiquidityUsd(String(nextPolicy.minLiquidityUsd));
    setApprovedRoutesInput(nextPolicy.approvedRoutes.join(", "));
    setApprovedTokensJson(JSON.stringify(nextPolicy.approvedTokens, null, 2));
    setAutoExecutionEnabled(nextPolicy.autoExecutionEnabled);
  }

  async function refreshTreasury() {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      const [trRes, polRes] = await Promise.all([
        fetch("/api/treasury", { cache: "no-store" }),
        fetch("/api/policies", { cache: "no-store" }),
      ]);
      if (!trRes.ok) {
        const err = (await trRes.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(err.error?.message ?? "Failed to reload treasury snapshot.");
      }
      if (!polRes.ok) {
        const err = (await polRes.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(err.error?.message ?? "Failed to reload policy history.");
      }
      const json = (await trRes.json()) as {
        snapshot: TreasurySnapshot;
        dailySpentUsd: number;
        activePolicy: TreasuryPolicy;
        squadsStatus: SquadsMultisigStatus;
      };
      setSnapshot(json.snapshot);
      setDailySpentUsd(json.dailySpentUsd);
      setPolicy(json.activePolicy);
      syncDraftFields(json.activePolicy);
      setSquads(json.squadsStatus);
      const polJson = (await polRes.json()) as { policies: TreasuryPolicy[] };
      setPolicies(polJson.policies);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to refresh treasury state");
    } finally {
      setRefreshing(false);
    }
  }

  async function handlePublishPolicy(e: React.FormEvent) {
    e.preventDefault();
    setSavingPolicy(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const parsedSmallAuto = Number(smallAutoLimitUsd);
      const parsedMediumChair = Number(mediumChairLimitUsd);
      const parsedMaxTrade = Number(maxTradeSizeUsd);
      const parsedDailyLimit = Number(dailySpendingLimitUsd);
      if (parsedSmallAuto > parsedMediumChair) {
        throw new Error("smallAutoLimitUsd must be <= mediumChairLimitUsd.");
      }
      if (parsedMaxTrade > parsedDailyLimit) {
        throw new Error("maxTradeSizeUsd cannot exceed dailySpendingLimitUsd.");
      }

      let parsedTokens: TreasuryPolicy["approvedTokens"];
      try {
        parsedTokens = JSON.parse(approvedTokensJson) as TreasuryPolicy["approvedTokens"];
      } catch {
        throw new Error("Approved tokens field must be valid JSON array.");
      }
      const parsedRoutes = approvedRoutesInput
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
      if (parsedRoutes.length === 0) {
        throw new Error("At least one approved execution route is required.");
      }

      const candidatePayload = {
        maxTradeSizeUsd: parsedMaxTrade,
        maxSingleTradePct: Number(maxSingleTradePct),
        maxTokenExposurePct: Number(maxTokenExposurePct),
        minStablecoinReserveUsd: Number(minStablecoinReserveUsd),
        minLiquidityUsd: Number(minLiquidityUsd),
        maxSlippageBps: Number(maxSlippageBps),
        maxPriceAgeSeconds: Number(maxPriceAgeSeconds),
        dailySpendingLimitUsd: parsedDailyLimit,
        smallAutoLimitUsd: parsedSmallAuto,
        mediumChairLimitUsd: parsedMediumChair,
        autoExecutionEnabled,
        approvedTokens: parsedTokens,
        approvedRoutes: parsedRoutes,
        changeReason: changeReason.trim(),
      };
      const preflight = UpdatePolicyBodySchema.safeParse(candidatePayload);
      if (!preflight.success) {
        const firstIssue = preflight.error.issues[0];
        throw new Error(
          `${firstIssue?.path.join(".") || "policy"}: ${firstIssue?.message ?? "Invalid policy parameters"}`
        );
      }

      const bodyStr = JSON.stringify(preflight.data);

      const headers = await signCommitteeActionHeaders({
        publicKey,
        signMessage,
        committeeId: committee.id,
        action: "UPDATE_POLICY",
        targetId: committee.id,
        rawBody: bodyStr,
      });

      const res = await fetch("/api/policies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...headers,
        },
        body: bodyStr,
      });

      const json = (await res.json()) as { policy?: TreasuryPolicy; error?: { message?: string } };
      if (!res.ok || !json.policy) {
        throw new Error(json.error?.message ?? "Policy publication rejected");
      }

      await refreshTreasury();
      setFeedback(`Published Policy v${json.policy.version} with Chair Ed25519 signature.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update policy");
    } finally {
      setSavingPolicy(false);
    }
  }

  const dailyPct =
    policy.dailySpendingLimitUsd > 0
      ? Math.min(100, Math.round((dailySpentUsd / policy.dailySpendingLimitUsd) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="k-h1 text-ink">
            Solana Devnet Treasury &amp; Policy Controls
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            Live Devnet vault balances, asset exposure limits, stablecoin reserve buffers, and
            versioned deterministic rules.
          </p>
        </div>

        <button
          type="button"
          onClick={refreshTreasury}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-line-strong k-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-ember/40 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span>Sync Devnet RPC</span>
        </button>
      </div>

      <WalletStatusCard members={members} />

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          {errorMsg}
        </div>
      ) : null}

      {feedback ? (
        <div className="rounded-2xl border border-positive/40 bg-positive/10 px-4 py-3 text-xs text-positive">
          {feedback}
        </div>
      ) : null}

      {/* Vault Balances + Spend / Reserve Meters */}
      <section className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-line k-surface p-5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-ink">Main Squads Treasury Vault</h2>
            <StatusBadge
              value={snapshot.multisigVault.rpcStatus === "ok" ? "available" : "unavailable"}
              label={snapshot.multisigVault.rpcStatus}
            />
          </div>
          <p className="mt-1 truncate font-mono text-[11px] text-ink-2">
            {snapshot.multisigVault.address ?? "Unconfigured"}
          </p>
          <p className="mt-3 font-mono text-xl font-bold text-ink">
            {snapshot.multisigVault.totalUsd !== null
              ? `$${snapshot.multisigVault.totalUsd.toFixed(2)} USD`
              : "USD Unavailable"}
          </p>
          <p className="mt-1 font-mono text-[11px] text-ink-2">
            SOL: {snapshot.multisigVault.solBalance ?? "Unavailable"} · Squads Threshold:{" "}
            {squads.threshold !== null
              ? `${squads.threshold}/${squads.membersCount ?? "?"}`
              : "Unconfigured"}
          </p>
        </div>

        <div className="rounded-2xl border border-line k-surface p-5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-ink">Restricted Small-Auto Account</h2>
            <StatusBadge
              value={
                snapshot.restrictedExecutionAccount.configured ? "available" : "unavailable"
              }
              label={snapshot.restrictedExecutionAccount.rpcStatus}
            />
          </div>
          <p className="mt-1 truncate font-mono text-[11px] text-ink-2">
            {snapshot.restrictedExecutionAccount.address ?? "Unconfigured"}
          </p>
          <p className="mt-3 font-mono text-xl font-bold text-ink">
            {snapshot.restrictedExecutionAccount.solBalance !== null
              ? `${snapshot.restrictedExecutionAccount.solBalance.toFixed(4)} SOL`
              : "Not Active"}
          </p>
          <p className="mt-1 font-mono text-[11px] text-ink-2">
            Isolated keypair · Capped ≤ ${policy.smallAutoLimitUsd} USD ·{" "}
            {policy.autoExecutionEnabled ? "Auto ON" : "Auto OFF"}
          </p>
        </div>

        <div className="rounded-2xl border border-line k-surface p-5 text-xs">
          <h2 className="font-semibold text-ink">Daily Spend &amp; Reserve Buffer</h2>
          <div className="mt-3 space-y-3">
            <div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-ink-2">UTC Daily Spend</span>
                <span className="text-ink">
                  ${dailySpentUsd.toFixed(2)} / ${policy.dailySpendingLimitUsd.toFixed(2)}
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunk">
                <div
                  className={`h-full ${dailyPct >= 90 ? "bg-danger" : "bg-ember"}`}
                  style={{ width: `${dailyPct}%` }}
                />
              </div>
            </div>

            <div className="rounded-lg border border-line bg-sunk/60 p-2.5 font-mono text-[11px]">
              <div className="flex justify-between">
                <span className="text-ink-2">Devnet tUSDC Balance</span>
                <span className="text-ink">
                  {snapshot.availableStablecoinBalance !== null
                    ? `$${snapshot.availableStablecoinBalance.toFixed(2)}`
                    : "Unavailable"}
                </span>
              </div>
              <div className="mt-1 flex justify-between">
                <span className="text-ink-2">Min Required Reserve</span>
                <span className="text-positive">
                  ${policy.minStablecoinReserveUsd.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Asset Exposure */}
      <section className="rounded-2xl border border-line k-surface p-5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-ink">
            SPL Asset Allocation &amp; Exposure Cap (Max {policy.maxTokenExposurePct}%)
          </h2>
          <span className="font-mono text-[11px] text-ink-2">
            Observed {snapshot.observedAt.replace("T", " ").slice(0, 19)}Z
          </span>
        </div>

        {exposureAssets.length === 0 ? (
          <p className="mt-3 text-ink-2">
            No priced SPL tokens currently indexed in Devnet vaults.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {exposureAssets.map((a) => (
              <div
                key={a.mint}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-line bg-sunk/60 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{a.symbol}</p>
                  <p className="truncate font-mono text-[10px] text-ink-3">{a.mint}</p>
                </div>
                <div className="flex items-center gap-4 font-mono">
                  <span className="text-ink">${a.usdValue.toFixed(2)} USD</span>
                  <span className="text-ember-ink">
                    {a.exposurePct !== null ? `${a.exposurePct}%` : "N/A"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Policy Editor (Chair signed) */}
      <section className="rounded-2xl border border-line k-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-warning" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">
              Deterministic Treasury Policy Engine (Active v{policy.version})
            </h2>
          </div>
          <span className="font-mono text-[11px] text-ink-2">
            Only Chair Ed25519 wallet signature can publish a new policy version
          </span>
        </div>

        <form onSubmit={handlePublishPolicy} className="mt-4 space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="text-ink-2">Max Trade Size (USD)</span>
              <input
                type="number"
                step="0.01"
                required
                value={maxTradeSizeUsd}
                onChange={(e) => setMaxTradeSizeUsd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Max Single Trade (% Treasury)</span>
              <input
                type="number"
                step="0.1"
                required
                value={maxSingleTradePct}
                onChange={(e) => setMaxSingleTradePct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Max Token Exposure (%)</span>
              <input
                type="number"
                step="0.1"
                required
                value={maxTokenExposurePct}
                onChange={(e) => setMaxTokenExposurePct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Min Stablecoin Reserve (USD)</span>
              <input
                type="number"
                step="0.01"
                required
                value={minStablecoinReserveUsd}
                onChange={(e) => setMinStablecoinReserveUsd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Daily Spending Limit (USD)</span>
              <input
                type="number"
                step="0.01"
                required
                value={dailySpendingLimitUsd}
                onChange={(e) => setDailySpendingLimitUsd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Small Auto Tier Cap (USD)</span>
              <input
                type="number"
                step="0.01"
                required
                value={smallAutoLimitUsd}
                onChange={(e) => setSmallAutoLimitUsd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Medium Chair Tier Cap (USD)</span>
              <input
                type="number"
                step="0.01"
                required
                value={mediumChairLimitUsd}
                onChange={(e) => setMediumChairLimitUsd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Max Slippage (bps)</span>
              <input
                type="number"
                required
                value={maxSlippageBps}
                onChange={(e) => setMaxSlippageBps(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Max Quote / Price Age (sec)</span>
              <input
                type="number"
                required
                value={maxPriceAgeSeconds}
                onChange={(e) => setMaxPriceAgeSeconds(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block">
              <span className="text-ink-2">Min Liquidity Threshold (USD)</span>
              <input
                type="number"
                step="0.01"
                required
                value={minLiquidityUsd}
                onChange={(e) => setMinLiquidityUsd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-ink-2">Approved Routes (comma-separated)</span>
              <input
                type="text"
                required
                value={approvedRoutesInput}
                onChange={(e) => setApprovedRoutesInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 font-mono text-ink"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-ink-2">Approved Devnet Tokens JSON (symbol, mint, coingeckoId)</span>
            <textarea
              rows={4}
              value={approvedTokensJson}
              onChange={(e) => setApprovedTokensJson(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line-strong bg-sunk/60 p-3 font-mono text-[11px] text-ink"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
            <label className="inline-flex items-center gap-2 text-ink">
              <input
                type="checkbox"
                checked={autoExecutionEnabled}
                onChange={(e) => setAutoExecutionEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-line-strong bg-sunk"
              />
              <span>Enable Restricted Auto-Execution for small_auto tier</span>
            </label>

            <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
              <input
                type="text"
                required
                minLength={5}
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
                placeholder="Audit reason for policy update"
                className="min-w-[240px] flex-1 rounded-lg border border-line-strong bg-sunk/60 px-3 py-2 text-ink"
              />
              <button
                type="submit"
                disabled={savingPolicy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-positive/40 bg-positive/15 px-4 py-2 font-semibold text-positive hover:bg-positive/25 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{savingPolicy ? "Signing..." : "Sign & Publish Policy Version"}</span>
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Policy Version History */}
      <section className="rounded-2xl border border-line k-surface p-5 text-xs">
        <h2 className="font-display text-lg font-bold text-ink">
          Policy Version History ({policies.length})
        </h2>
        <ul className="mt-3 space-y-2">
          {policies.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-sunk/60 px-3.5 py-2.5 font-mono text-[11px]"
            >
              <div>
                <span className="font-semibold text-ink">v{p.version}</span>{" "}
                {p.isActive ? (
                  <span className="ml-1 rounded bg-positive/20 px-1.5 py-0.5 text-[10px] text-positive">
                    ACTIVE
                  </span>
                ) : null}
                <p className="mt-0.5 font-sans text-ink-2">{p.changeReason}</p>
              </div>
              <span className="text-ink-2">
                max ${p.maxTradeSizeUsd} · daily ${p.dailySpendingLimitUsd} · reserve $
                {p.minStablecoinReserveUsd} · by {p.createdBy.slice(0, 10)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
