"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { KlyroMark } from "@/components/brand/AgentAvatar";

const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  {
    ssr: false,
    loading: () => <div className="h-[2.375rem] w-36 rounded-xl bg-sunk-2" />,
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

function navLinkClass(active: boolean) {
  return active
    ? "bg-ink text-card shadow-[0_2px_0_#2e241d24]"
    : "text-ink-2 hover:bg-sunk hover:text-ink";
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen flex-col bg-cream text-ink">
      <header className="sticky top-0 z-30 bg-cream/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tight">
              <KlyroMark className="h-8 w-8" />
              <span>klyro</span>
            </Link>

            <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`rounded-xl px-3 py-1.5 text-sm font-bold transition-colors ${navLinkClass(active)}`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-ember/25 bg-ember-soft px-2.5 py-0.5 text-xs font-bold text-ember-ink sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-ember" />
              Solana Devnet
            </span>
            <WalletMultiButton />
          </div>
        </div>

        {/* Mobile / tablet nav bar */}
        <nav
          aria-label="Mobile Navigation"
          className="k-dashed-top flex items-center gap-1 overflow-x-auto px-4 py-2 lg:hidden"
        >
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap rounded-xl px-2.5 py-1 text-xs font-bold ${navLinkClass(active)}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">{children}</main>

      <footer className="relative isolate mt-12 overflow-hidden px-4 pt-8 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-3">
          <span>Klyro · AI Investment Committee on Solana Devnet</span>
          <span>Non-Custodial Governance &amp; Deterministic Treasury Policy Engine</span>
        </div>
        <p
          aria-hidden="true"
          className="mt-4 select-none text-center font-display text-[clamp(96px,20vw,280px)] font-extrabold leading-[0.8] tracking-[-0.04em] text-[#6f826f]"
        >
          klyro
        </p>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-64 bg-[radial-gradient(600px_200px_at_20%_60%,#f6c9a8aa,transparent),radial-gradient(500px_200px_at_85%_70%,#c9d7c6aa,transparent)]"
        />
      </footer>
    </div>
  );
}
