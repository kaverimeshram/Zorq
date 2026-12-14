import { AuditClient } from "@/components/audit/AuditClient";
import { listAuditEvents, verifyCommitteeAuditChain } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const overview = await getCommitteeOverview();
  const [events, chainValid] = await Promise.all([
    listAuditEvents({
      committeeId: overview.committee.id,
      limit: 200,
    }),
    verifyCommitteeAuditChain(overview.committee.id),
  ]);

  return <AuditClient initialEvents={events} initialChainValid={chainValid} />;
}
