export default async function ProposalDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-50">Proposal Details</h1>
        <p className="mt-1 font-mono text-xs text-slate-400">Proposal ID: {id}</p>
      </div>

      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="text-base font-semibold text-slate-100">Milestone 2–4 Deliverable</h2>
        <p className="mt-2 text-sm text-slate-300">
          Full investment thesis, Analyst report, Risk Agent objections, Treasurer execution quote, and Human Chair
          approval controls will appear here as Milestones 2–4 are implemented.
        </p>
      </section>
    </div>
  );
}
