"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-2xl rounded-xl border border-rose-500/40 bg-[#111827] p-6 text-slate-100">
      <h1 className="text-lg font-semibold text-rose-300">Unable to load Devnet dashboard</h1>
      <p className="mt-2 text-sm text-slate-300">
        {error.message || "An unexpected server error occurred while loading committee state."}
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-4 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
      >
        Retry
      </button>
    </div>
  );
}
