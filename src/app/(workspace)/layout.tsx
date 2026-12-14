import { AppShell } from "@/components/layout/AppShell";
import { WalletProviders } from "@/components/wallet/WalletProviders";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <WalletProviders>
      <AppShell>{children}</AppShell>
    </WalletProviders>
  );
}
