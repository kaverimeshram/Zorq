export default function AuditLogPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-50">Audit Log</h1>
        <p className="mt-1 text-sm text-slate-400">
          Tamper-evident chronological record of proposals, evidence snapshots, agent disagreements, votes, policy changes, and Devnet signatures.
        </p>
      </div>

      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="text-base font-semibold text-slate-100">Milestone 5 Deliverable</h2>
        <p className="mt-2 text-sm text-slate-300">
          The hash-chained audit timeline and Solana Explorer verification links will be populated once committee
          deliberation, policy updates, and Devnet execution are wired in Milestones 2–5.
        </p>
      </section>
    </div>
  );
}
