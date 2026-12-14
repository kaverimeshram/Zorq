import { TransactionsClient } from "@/components/transactions/TransactionsClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { listTransactions } from "@/lib/db/governance-repo";

export const dynamic = "force-dynamic";

export default async function TransactionsPage() {
  const overview = await getCommitteeOverview();
  const transactions = await listTransactions({
    committeeId: overview.committee.id,
    limit: 100,
  });

  return <TransactionsClient initialTransactions={transactions} />;
}
