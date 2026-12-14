import { OpportunitiesClient } from "@/components/opportunities/OpportunitiesClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { listOpportunities } from "@/lib/db/intelligence-repo";

export const dynamic = "force-dynamic";

export default async function OpportunitiesPage() {
  const overview = await getCommitteeOverview();
  const opportunities = await listOpportunities(overview.committee.id, 30);

  return (
    <OpportunitiesClient
      committeeId={overview.committee.id}
      initialOpportunities={opportunities}
      dataSource={overview.dataSource}
    />
  );
}
