export type SandboxDecision = "approve" | "reject";

/** The exact text a judge's demo wallet signs. Shared by the browser and the server. */
export function buildSandboxVoteMessage(params: {
  walletAddress: string;
  decision: SandboxDecision;
  amountUsd: number;
  tokenAddress: string;
  timestamp: string;
  nonce: string;
}): string {
  return [
    "klyro-judge-sandbox",
    "vote",
    params.decision,
    params.amountUsd.toFixed(2),
    params.tokenAddress,
    params.walletAddress,
    params.timestamp,
    params.nonce,
  ].join("|");
}
