"use client";

import "@solana/wallet-adapter-react-ui/styles.css";
import { useMemo } from "react";
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { parsePublicEnv } from "@/lib/config/public-env";

export function WalletProviders({ children }: { children: React.ReactNode }) {
  // Pass explicit NEXT_PUBLIC_* keys so Next.js inlines them in the client bundle,
  // while still enforcing Devnet-only and non-mainnet URL validation via parsePublicEnv.
  const publicEnv = useMemo(
    () =>
      parsePublicEnv({
        NEXT_PUBLIC_SOLANA_NETWORK: process.env.NEXT_PUBLIC_SOLANA_NETWORK,
        NEXT_PUBLIC_SOLANA_RPC_URL: process.env.NEXT_PUBLIC_SOLANA_RPC_URL,
        NEXT_PUBLIC_COMMITTEE_NAME: process.env.NEXT_PUBLIC_COMMITTEE_NAME,
        NEXT_PUBLIC_TREASURY_VAULT_ADDRESS: process.env.NEXT_PUBLIC_TREASURY_VAULT_ADDRESS,
        NEXT_PUBLIC_MULTISIG_ADDRESS: process.env.NEXT_PUBLIC_MULTISIG_ADDRESS,
        NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS: process.env.NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS,
        NEXT_PUBLIC_TEST_STABLECOIN_MINT: process.env.NEXT_PUBLIC_TEST_STABLECOIN_MINT,
        NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      }),
    []
  );

  const wallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter({ network: WalletAdapterNetwork.Devnet }),
    ],
    []
  );

  return (
    <ConnectionProvider endpoint={publicEnv.rpcUrl}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
