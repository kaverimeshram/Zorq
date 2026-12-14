import type { Metadata } from "next";
import { Baloo_2, JetBrains_Mono, Quicksand } from "next/font/google";
import { AppShell } from "@/components/layout/AppShell";
import { WalletProviders } from "@/components/wallet/WalletProviders";
import "./globals.css";

const baloo = Baloo_2({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-baloo" });
const quicksand = Quicksand({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-quicksand" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-jetbrains" });

export const metadata: Metadata = {
  title: "Klyro — AI Investment Committee on Solana Devnet",
  description:
    "Multi-agent Solana Devnet investment committee with CoinGecko evidence, independent risk challenge, and deterministic policy enforcement.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${baloo.variable} ${quicksand.variable} ${jetbrains.variable}`}>
      <head>
        <meta name="color-scheme" content="light" />
      </head>
      <body className="antialiased">
        <WalletProviders>
          <AppShell>{children}</AppShell>
        </WalletProviders>
      </body>
    </html>
  );
}
