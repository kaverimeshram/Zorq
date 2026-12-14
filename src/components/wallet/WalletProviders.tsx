"use client";

import "@solana/wallet-adapter-react-ui/styles.css";
import { useMemo } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";

const DEVNET_RPC_ENDPOINT =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL &&
  !process.env.NEXT_PUBLIC_SOLANA_RPC_URL.toLowerCase().includes("mainnet")
    ? process.env.NEXT_PUBLIC_SOLANA_RPC_URL
    : "https://api.devnet.solana.com";

export function WalletProviders({ children }: { children: React.ReactNode }) {
  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    []
  );

  return (
    <ConnectionProvider endpoint={DEVNET_RPC_ENDPOINT}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
