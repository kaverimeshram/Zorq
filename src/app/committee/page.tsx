export default function CommitteeRoomPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-50">Committee Room</h1>
        <p className="mt-1 text-sm text-slate-400">
          Side-by-side deliberation between Scout, Analyst, Risk Agent, Treasurer, and Human Chair.
        </p>
      </div>

      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="text-base font-semibold text-slate-100">Milestone 2 Deliverable</h2>
        <p className="mt-2 text-sm text-slate-300">
          Agent intelligence and the Analyst vs. Risk Agent disagreement view are scheduled for{" "}
          <strong>Milestone 2</strong>. No simulated agent deliberations are shown in Milestone 1.
        </p>
      </section>
    </div>
  );
}
