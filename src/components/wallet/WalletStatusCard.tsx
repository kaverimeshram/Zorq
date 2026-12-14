"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { Wallet } from "lucide-react";
import type { Member } from "@/types/domain";

export function WalletStatusCard({ members }: { members: Member[] }) {
  const { connection } = useConnection();
  const { publicKey, connected, wallet } = useWallet();
  const [solBalance, setSolBalance] = useState<number | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!connected || !publicKey) {
      setSolBalance(null);
      setBalanceError(null);
      return;
    }

    connection
      .getBalance(publicKey, "confirmed")
      .then((lamports) => {
        if (!active) return;
        setSolBalance(lamports / LAMPORTS_PER_SOL);
        setBalanceError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setSolBalance(null);
        setBalanceError(err instanceof Error ? err.message : "Failed to fetch Devnet balance");
      });

    return () => {
      active = false;
    };
  }, [connected, publicKey, connection]);

  const address = publicKey?.toBase58() ?? null;
  const matchedMember = address
    ? members.find((m) => m.walletAddress === address) ?? null
    : null;

  return (
    <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <Wallet className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Connected Devnet Wallet</h2>
            <p className="text-xs text-slate-400">
              {connected && wallet ? `${wallet.adapter.name} · Solana Devnet` : "No wallet connected"}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
            connected
              ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border border-slate-700 bg-slate-800 text-slate-300"
          }`}
        >
          {connected ? "Connected" : "Disconnected"}
        </span>
      </div>

      {connected && address ? (
        <dl className="mt-4 grid gap-3 border-t border-slate-800 pt-4 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-slate-400">Public Key</dt>
            <dd className="mt-1 font-mono text-slate-200 break-all">{address}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Devnet SOL Balance</dt>
            <dd className="mt-1 font-mono text-sm font-semibold text-slate-100">
              {balanceError
                ? `RPC error: ${balanceError}`
                : solBalance !== null
                  ? `${solBalance.toFixed(4)} SOL`
                  : "Loading..."}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Committee Role</dt>
            <dd className="mt-1 font-medium text-slate-200">
              {matchedMember
                ? `${matchedMember.displayName} (${matchedMember.role})`
                : members.length === 0
                  ? "No DB members seeded yet"
                  : "Observer (wallet not in committee list)"}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="mt-3 text-xs text-slate-400">
          Use the Connect Wallet button in the top bar to connect a Phantom or Solflare wallet on Solana Devnet.
        </p>
      )}
    </section>
  );
}
