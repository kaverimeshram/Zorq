import { GovernanceClient } from "@/components/governance/GovernanceClient";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { listApprovalRequests } from "@/lib/db/governance-repo";
import { listProposals } from "@/lib/db/intelligence-repo";
import { createDevnetConnection } from "@/lib/solana/connection";
import { inspectSquadsMultisig } from "@/lib/solana/squads";

export const dynamic = "force-dynamic";

export default async function GovernancePage() {
  const overview = await getCommitteeOverview();
  const connection = createDevnetConnection();
  const [approvals, proposals, squads] = await Promise.all([
    listApprovalRequests({ committeeId: overview.committee.id, limit: 50 }),
    listProposals({ committeeId: overview.committee.id, limit: 50 }),
    inspectSquadsMultisig({
      multisigAddress: overview.committee.multisigAddress,
      connection,
    }),
  ]);

  return (
    <GovernanceClient
      committee={overview.committee}
      initialPolicy={overview.activePolicy}
      initialMembers={overview.members}
      initialApprovals={approvals}
      initialProposals={proposals}
      initialSquads={squads}
    />
  );
}
