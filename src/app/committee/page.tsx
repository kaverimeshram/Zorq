import { CommitteeRoomClient } from "@/components/committee/CommitteeRoomClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import {
  getCommitteeProposalBundle,
  listProposals,
} from "@/lib/db/intelligence-repo";

export const dynamic = "force-dynamic";

export default async function CommitteeRoomPage() {
  const overview = await getCommitteeOverview();
  const proposals = await listProposals({ committeeId: overview.committee.id, limit: 25 });
  const initialBundle = proposals[0]
    ? await getCommitteeProposalBundle(proposals[0].id)
    : null;

  return (
    <CommitteeRoomClient
      committeeId={overview.committee.id}
      initialProposals={proposals}
      initialBundle={initialBundle}
    />
  );
}
