import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { fetchTreasurySnapshot } from "@/lib/solana/connection";
import type { VaultSnapshot } from "@/types/domain";

export const dynamic = "force-dynamic";

function VaultCard({ vault, subtitle }: { vault: VaultSnapshot; subtitle: string }) {
  return (
    <section className="min-w-0 rounded-xl border border-slate-800 bg-[#111827] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-100">{vault.label}</h2>
          <p className="text-xs text-slate-400">{subtitle}</p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
            vault.rpcStatus === "ok"
              ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : vault.rpcStatus === "unconfigured"
                ? "border border-slate-700 bg-slate-800 text-slate-300"
                : "border border-rose-500/40 bg-rose-500/10 text-rose-300"
          }`}
        >
          {vault.rpcStatus === "ok"
            ? "Devnet RPC Live"
            : vault.rpcStatus === "unconfigured"
              ? "Unconfigured"
              : "RPC Error"}
        </span>
      </div>

      <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
          <dt className="text-slate-400">Account Address (Devnet)</dt>
          <dd className="mt-1 font-mono text-slate-200 break-all">
            {vault.address ?? "Not configured"}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
          <dt className="text-slate-400">Native SOL Balance</dt>
          <dd className="mt-1 font-mono text-sm font-semibold text-slate-100">
            {vault.solBalance !== null ? `${vault.solBalance.toFixed(4)} SOL` : "Unavailable"}
          </dd>
        </div>
      </dl>

      {vault.errorMessage ? (
        <p role="alert" className="mt-3 text-xs text-rose-300">
          {vault.errorMessage}
        </p>
      ) : null}

      <div
        tabIndex={0}
        role="region"
        aria-label={`${vault.label} SPL Token Balances`}
        className="table-scroll-region mt-4"
      >
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th scope="col" className="py-2 pr-4 font-medium">Token</th>
              <th scope="col" className="py-2 pr-4 font-medium">Mint</th>
              <th scope="col" className="py-2 pr-4 font-medium">Balance</th>
              <th scope="col" className="py-2 font-medium">USD Value</th>
            </tr>
          </thead>
          <tbody>
            {vault.tokens.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-4 text-center text-slate-400">
                  {vault.configured
                    ? "No SPL token accounts found on Devnet for this address."
                    : "Configure a Devnet public key to inspect live SPL balances."}
                </td>
              </tr>
            ) : (
              vault.tokens.map((token) => (
                <tr key={token.mint} className="border-b border-slate-800/60 text-slate-200">
                  <th scope="row" className="py-2 pr-4 font-semibold">{token.symbol}</th>
                  <td className="py-2 pr-4 font-mono text-slate-400">{token.mint}</td>
                  <td className="py-2 pr-4 font-mono">{token.amount.toLocaleString("en-US")}</td>
                  <td className="py-2">
                    {token.usdValue !== null
                      ? `$${token.usdValue.toFixed(2)}`
                      : `Unavailable (${token.priceStatus})`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default async function TreasuryPage() {
  const overview = await getCommitteeOverview();
  const snapshot = await fetchTreasurySnapshot({
    multisigVaultAddress: overview.committee.treasuryAddress,
    restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
    stablecoinMint: overview.committee.baseStablecoinMint,
    knownTokens: overview.activePolicy.approvedTokens,
  });

  const policy = overview.activePolicy;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-50">Treasury &amp; Policy</h1>
        <p className="mt-1 text-sm text-slate-400">
          On-chain Devnet custody separation and active committee policy v{policy.version}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <VaultCard
          vault={snapshot.multisigVault}
          subtitle="Main Squads v4 Multisig Treasury (Medium & Large human-authorized trades)"
        />
        <VaultCard
          vault={snapshot.restrictedExecutionAccount}
          subtitle="Separately bounded Devnet sub-account for Small (≤ $25) auto-execution"
        />
      </div>

      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <h2 className="text-base font-semibold text-slate-100">
          Active Treasury Policy (Version {policy.version})
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Policy editing and versioned updates launch in Milestone 3 (enforced server-side outside AI prompts).
        </p>
        <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <dt className="text-slate-400">Max Trade Size</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-100">${policy.maxTradeSizeUsd}</dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <dt className="text-slate-400">Max Token Exposure</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-100">{policy.maxTokenExposurePct}%</dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <dt className="text-slate-400">Min Stablecoin Reserve</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-100">${policy.minStablecoinReserveUsd}</dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <dt className="text-slate-400">Daily Spending Limit</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-100">${policy.dailySpendingLimitUsd}</dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <dt className="text-slate-400">Max Slippage</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-100">{policy.maxSlippageBps} bps</dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <dt className="text-slate-400">Small Auto Limit</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-100">
              ${policy.smallAutoLimitUsd} ({policy.autoExecutionEnabled ? "Enabled" : "Paused"})
            </dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <dt className="text-slate-400">Medium Chair Limit</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-100">${policy.mediumChairLimitUsd}</dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0d1322] p-3">
            <dt className="text-slate-400">Approved Routes</dt>
            <dd className="mt-1 font-mono text-slate-200">{policy.approvedRoutes.join(", ")}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
