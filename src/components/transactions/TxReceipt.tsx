import type { TransactionSummary } from "@/types/domain";

export function describeTransaction(tx: TransactionSummary): { headline: string; how: string } {
  const amount = `$${tx.amountUsd.toFixed(2)}`;
  const how =
    tx.executionMode === "restricted_auto"
      ? "Agent mandate: the agent's key used its Squads spending limit, which caps how much it can move per day and where."
      : "Committee approval: a member wallet created, approved and executed a Squads vault transaction.";
  switch (tx.status) {
    case "confirmed":
      return { headline: `The treasury vault sent ${amount} of test USDC to the trade escrow.`, how };
    case "submitted":
      return { headline: `Sending ${amount} from the treasury vault. Waiting for Solana to confirm.`, how };
    case "failed":
      return { headline: `Nothing moved. The ${amount} transfer failed.`, how };
    default:
      return {
        headline:
          tx.simulationStatus === "passed"
            ? `${amount} transfer is ready: it passed a Solana simulation and waits for a signature.`
            : `${amount} transfer is prepared and not yet simulated.`,
        how,
      };
  }
}

export function TxReceipt({ tx }: { tx: TransactionSummary }) {
  const { headline, how } = describeTransaction(tx);
  return (
    <div className="rounded-lg border border-line bg-sunk/40 p-3">
      <p className="text-sm font-semibold text-ink">{headline}</p>
      <p className="mt-1 text-[11px] text-ink-2">{how}</p>
      <p className="mt-1 text-[11px] text-ink-3">
        Solana Devnet test funds. The escrow transfer stands in for a swap, because Devnet has no liquid market for
        the test token.
      </p>
    </div>
  );
}
