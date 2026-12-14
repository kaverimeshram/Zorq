"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-danger/40 k-surface p-6 text-ink">
      <h1 className="text-lg font-semibold text-danger">Unable to load Devnet dashboard</h1>
      <p className="mt-2 text-sm text-ink-2">
        {error.message || "An unexpected server error occurred while loading committee state."}
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-4 rounded-lg border border-line-strong bg-sunk px-3.5 py-2 text-xs font-semibold text-ink hover:bg-sunk-2"
      >
        Retry
      </button>
    </div>
  );
}
