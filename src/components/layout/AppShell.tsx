"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";

const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  {
    ssr: false,
    loading: () => (
      <div className="h-9 w-36 rounded-lg border border-slate-700 bg-slate-900/80" />
    ),
  }
);

const NAV_ITEMS = [
  { href: "/", label: "Dashboard" },
  { href: "/committee", label: "Committee Room" },
  { href: "/opportunities", label: "Opportunities" },
  { href: "/treasury", label: "Treasury" },
  { href: "/governance", label: "Governance" },
  { href: "/transactions", label: "Transactions" },
  { href: "/audit", label: "Audit" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen flex-col bg-[#0a0f1c] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0d1322]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold tracking-tight text-slate-50">
                AI Investment Committee
              </span>
            </Link>

            <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border border-sky-500/40 bg-sky-500/15 text-sky-200"
                        : "text-slate-300 hover:bg-slate-800/70 hover:text-slate-100"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] font-medium text-emerald-300 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Solana Devnet
            </span>
            <WalletMultiButton />
          </div>
        </div>

        {/* Mobile / tablet nav bar */}
        <nav
          aria-label="Mobile Navigation"
          className="flex items-center gap-1 overflow-x-auto border-t border-slate-800/70 px-4 py-2 lg:hidden"
        >
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium ${
                  active
                    ? "border border-sky-500/40 bg-sky-500/15 text-sky-200"
                    : "text-slate-400 hover:text-slate-100"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>

      <footer className="border-t border-slate-800/80 bg-[#0d1322] py-4 text-center text-xs text-slate-500">
        AI Investment Committee — Solana Devnet · Non-Custodial Governance &amp; Deterministic
        Treasury Policy Engine
      </footer>
    </div>
  );
}
