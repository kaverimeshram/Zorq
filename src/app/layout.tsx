import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { WalletProviders } from "@/components/wallet/WalletProviders";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Investment Committee — Solana Devnet Treasury",
  description:
    "Multi-agent Solana Devnet investment committee with CoinGecko evidence, independent risk challenge, and deterministic policy enforcement.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta name="color-scheme" content="dark" />
      </head>
      <body className="antialiased">
        <WalletProviders>
          <AppShell>{children}</AppShell>
        </WalletProviders>
      </body>
    </html>
  );
}
