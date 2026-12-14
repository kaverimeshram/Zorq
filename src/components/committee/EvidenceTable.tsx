import { StatusBadge } from "@/components/committee/StatusBadge";
import type { EvidenceSnapshot } from "@/types/domain";

function formatMetricValue(snap: EvidenceSnapshot): string {
  if (snap.dataStatus === "unavailable" || snap.metricValue === null) {
    return "Unavailable";
  }
  if (snap.metricUnit === "USD") {
    if (snap.metricValue < 0.01 && snap.metricValue > 0) {
      return `$${snap.metricValue.toFixed(6)}`;
    }
    return `$${snap.metricValue.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `${snap.metricValue.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${snap.metricUnit}`;
}

export function EvidenceTable({
  snapshots,
  emptyMessage = "No persisted evidence snapshots recorded for this proposal yet.",
}: {
  snapshots: EvidenceSnapshot[];
  emptyMessage?: string;
}) {
  return (
    <div tabIndex={0} role="region" aria-label="Persisted Evidence Snapshots" className="table-scroll-region">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-slate-800 text-slate-400">
            <th scope="col" className="py-2 pr-4 font-medium">Agent</th>
            <th scope="col" className="py-2 pr-4 font-medium">Metric</th>
            <th scope="col" className="py-2 pr-4 font-medium">Value</th>
            <th scope="col" className="py-2 pr-4 font-medium">Status</th>
            <th scope="col" className="py-2 pr-4 font-medium">Source &amp; Endpoint</th>
            <th scope="col" className="py-2 font-medium">Observed At</th>
          </tr>
        </thead>
        <tbody>
          {snapshots.length === 0 ? (
            <tr>
              <td colSpan={6} className="py-6 text-center text-slate-400">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            snapshots.map((snap) => (
              <tr key={snap.id} className="border-b border-slate-800/60 text-slate-200">
                <td className="py-2 pr-4 font-mono uppercase text-slate-300">{snap.agentType}</td>
                <th scope="row" className="py-2 pr-4 font-mono font-normal text-slate-100">
                  <div>{snap.metricName}</div>
                  <div className="text-[10px] text-slate-500">{snap.id.slice(0, 8)}</div>
                </th>
                <td className="py-2 pr-4 font-mono font-semibold text-slate-100">
                  {formatMetricValue(snap)}
                </td>
                <td className="py-2 pr-4">
                  <StatusBadge value={snap.dataStatus} />
                </td>
                <td className="py-2 pr-4 font-mono text-[11px] text-slate-300">
                  <span className="text-slate-400">{snap.source}:</span> {snap.endpointRef}
                </td>
                <td className="py-2 font-mono text-[11px] text-slate-400">
                  {new Date(snap.observedAt).toISOString().replace("T", " ").slice(0, 19)}Z
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
