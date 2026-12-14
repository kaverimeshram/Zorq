import { KlyroMark } from "@/components/brand/AgentAvatar";

export default function WorkspaceLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-10 sm:px-6"
    >
      <div className="flex items-center gap-3 text-ink-2">
        <KlyroMark className="h-7 w-7 animate-pulse" />
        <span className="font-bold">Loading live committee data…</span>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-sunk" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-2xl bg-sunk" />
    </div>
  );
}
