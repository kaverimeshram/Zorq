const JUPITER_QUOTE_URL = "https://lite-api.jup.ag/swap/v1/quote";
const MAINNET_RPC_URL = "https://api.mainnet-beta.solana.com";
const MAINNET_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const REQUEST_TIMEOUT_MS = 6_000;

export interface JupiterMainnetQuote {
  status: "available" | "unavailable";
  inputUsd: number;
  outputMint: string;
  outAmountUi: number | null;
  effectivePriceUsd: number | null;
  routeLabels: string[];
  contextSlot: number | null;
  observedAt: string;
  error: string | null;
}

async function getMintDecimals(mint: string): Promise<number> {
  const res = await fetch(MAINNET_RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenSupply", params: [mint] }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const json = (await res.json()) as { result?: { value?: { decimals?: number } } };
  const decimals = json.result?.value?.decimals;
  if (typeof decimals !== "number") throw new Error("mint decimals unavailable on mainnet");
  return decimals;
}

/**
 * Read-only Jupiter mainnet quote for buying `outputMint` with `inputUsd` of USDC.
 * Used as reference evidence only: Klyro executes on Devnet and never sends this route.
 */
export async function getJupiterMainnetQuote(params: {
  outputMint: string;
  inputUsd: number;
  slippageBps?: number;
}): Promise<JupiterMainnetQuote> {
  const observedAt = new Date().toISOString();
  const base = {
    inputUsd: params.inputUsd,
    outputMint: params.outputMint,
    observedAt,
  };
  if (params.outputMint === MAINNET_USDC_MINT || params.inputUsd <= 0) {
    return { ...base, status: "unavailable", outAmountUi: null, effectivePriceUsd: null, routeLabels: [], contextSlot: null, error: "no swap needed" };
  }
  try {
    const query = new URLSearchParams({
      inputMint: MAINNET_USDC_MINT,
      outputMint: params.outputMint,
      amount: String(Math.round(params.inputUsd * 1_000_000)),
      slippageBps: String(params.slippageBps ?? 50),
    });
    const [quoteRes, decimals] = await Promise.all([
      fetch(`${JUPITER_QUOTE_URL}?${query}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
      getMintDecimals(params.outputMint),
    ]);
    const quote = (await quoteRes.json()) as {
      outAmount?: string;
      contextSlot?: number;
      routePlan?: Array<{ swapInfo?: { label?: string } }>;
      error?: string;
    };
    if (!quoteRes.ok || !quote.outAmount) {
      throw new Error(quote.error ?? `Jupiter quote HTTP ${quoteRes.status}`);
    }
    const outAmountUi = Number(quote.outAmount) / 10 ** decimals;
    return {
      ...base,
      status: outAmountUi > 0 ? "available" : "unavailable",
      outAmountUi,
      effectivePriceUsd: outAmountUi > 0 ? params.inputUsd / outAmountUi : null,
      routeLabels: (quote.routePlan ?? []).map((r) => r.swapInfo?.label ?? "unknown"),
      contextSlot: quote.contextSlot ?? null,
      error: null,
    };
  } catch (err) {
    return {
      ...base,
      status: "unavailable",
      outAmountUi: null,
      effectivePriceUsd: null,
      routeLabels: [],
      contextSlot: null,
      error: err instanceof Error ? err.message : "Jupiter quote failed",
    };
  }
}
