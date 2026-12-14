import Link from "next/link";
import { z } from "zod";
import { ProposalDetailClient } from "@/components/proposals/ProposalDetailClient";
import { getCommitteeProposalBundle } from "@/lib/db/intelligence-repo";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export default async function ProposalDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const bundle = UuidSchema.safeParse(id).success
    ? await getCommitteeProposalBundle(id)
    : null;

  if (!bundle) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-50">Proposal Not Found</h1>
        <p className="text-sm text-slate-400">
          No persisted proposal was found for ID <code className="font-mono">{id}</code>.
        </p>
        <Link href="/committee" className="text-sm font-medium text-sky-400 hover:underline">
          ← Return to Committee Room
        </Link>
      </div>
    );
  }

  return <ProposalDetailClient initialBundle={bundle} />;
}
