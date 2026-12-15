import { TryClient } from "@/components/try/TryClient";
import { listAuditEvents } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { listTransactions } from "@/lib/db/governance-repo";
import type { AutopilotRunResult } from "@/lib/agents/autopilot";

export const dynamic = "force-dynamic";

export const metadata = { title: "Try Zorq" };

export default async function TryPage() {
  const overview = await getCommitteeOverview();
  const [transactions, events] = await Promise.all([
    listTransactions({ committeeId: overview.committee.id, limit: 20 }),
    listAuditEvents({ committeeId: overview.committee.id, limit: 200 }),
  ]);
  const runs = events
    .filter((e) => e.eventType === "AUTOPILOT_RUN")
    .slice(0, 5)
    .map((e) => e.eventData as unknown as AutopilotRunResult);

  return (
    <TryClient
      preview={overview.dataSource !== "supabase"}
      latestTransaction={transactions.find((t) => t.status === "confirmed") ?? null}
      runs={runs}
      mandate={{
        autoExecutionEnabled: overview.activePolicy.autoExecutionEnabled,
        smallAutoLimitUsd: overview.activePolicy.smallAutoLimitUsd,
        mediumChairLimitUsd: overview.activePolicy.mediumChairLimitUsd,
        maxTradeSizeUsd: overview.activePolicy.maxTradeSizeUsd,
      }}
      approvedTokens={overview.activePolicy.approvedTokens.map((t) => ({
        mint: t.mint,
        symbol: t.symbol,
        coingeckoId: t.coingeckoId,
      }))}
    />
  );
}
