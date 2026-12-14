import { NextResponse } from "next/server";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { describeSecuritySignals, SOLANA_ADDRESS_REGEX, summarizeOnchainToken } from "@/lib/market/onchain";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

type Verdict = "pass" | "caution" | "block" | "unknown";

/**
 * Read-only, no-wallet token check: the same CoinGecko onchain signals the Risk agent
 * uses (liquidity, holder concentration, mint/freeze authority, honeypot flag).
 */
export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address")?.trim() ?? "";
  if (!SOLANA_ADDRESS_REGEX.test(address)) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Enter a Solana token mint address.");
  }
  try {
    const coingecko = getCoinGeckoClient();
    const [dataRes, infoRes] = await Promise.all([
      coingecko.getOnchainTokenData(address),
      coingecko.getOnchainTokenInfo(address),
    ]);
    const dataOk = dataRes.status === "available";
    const infoOk = infoRes.status === "available";
    if (!dataOk && !infoOk) {
      return apiErrorResponse(
        502,
        "ERR_UPSTREAM_DATA",
        dataRes.error?.message ?? "CoinGecko has no onchain data for this address."
      );
    }
    const summary = summarizeOnchainToken(dataOk ? dataRes.data : null, infoOk ? infoRes.data : null);
    const attrs = dataOk ? dataRes.data?.data.attributes : undefined;

    const checks: { label: string; verdict: Verdict; detail: string }[] = [];
    const flag = (label: string, value: "yes" | "no" | null, bad: Verdict, explain: string) =>
      checks.push({
        label,
        verdict: value === null ? "unknown" : value === "yes" ? bad : "pass",
        detail: value === null ? "Not reported by CoinGecko" : value === "yes" ? explain : "No",
      });
    flag("Honeypot", summary.isHoneypot, "block", "Flagged: holders may not be able to sell");
    flag("Mint authority", summary.mintAuthority, "caution", "Active: supply can still be inflated");
    flag("Freeze authority", summary.freezeAuthority, "caution", "Active: balances can be frozen");
    checks.push({
      label: "DEX liquidity",
      verdict:
        summary.liquidityUsd === null ? "unknown" : summary.liquidityUsd >= 250_000 ? "pass" : summary.liquidityUsd >= 50_000 ? "caution" : "block",
      detail: summary.liquidityUsd === null ? "Not reported" : `$${Math.round(summary.liquidityUsd).toLocaleString("en-US")}`,
    });
    checks.push({
      label: "Top 10 holders",
      verdict:
        summary.top10HolderPct === null ? "unknown" : summary.top10HolderPct <= 30 ? "pass" : summary.top10HolderPct <= 60 ? "caution" : "block",
      detail: summary.top10HolderPct === null ? "Not reported" : `${summary.top10HolderPct.toFixed(1)}% of supply`,
    });

    const verdict: Verdict = checks.some((c) => c.verdict === "block")
      ? "block"
      : checks.some((c) => c.verdict === "caution")
        ? "caution"
        : checks.every((c) => c.verdict === "unknown")
          ? "unknown"
          : "pass";

    return NextResponse.json(
      {
        address,
        name: attrs?.name ?? null,
        symbol: attrs?.symbol ?? null,
        summary,
        signals: infoOk ? describeSecuritySignals(summary) : [],
        checks,
        verdict,
        source: {
          provider: "CoinGecko API",
          endpoints: [
            `/onchain/networks/solana/tokens/${address}?include=top_pools`,
            `/onchain/networks/solana/tokens/${address}/info`,
          ],
          fetchedAt: new Date().toISOString(),
        },
      },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } }
    );
  } catch (error) {
    return apiErrorResponse(500, "ERR_UPSTREAM_DATA", error instanceof Error ? error.message : "Token check failed");
  }
}
