import { NextResponse } from "next/server";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import {
  describeSecuritySignals,
  holderConcentrationVerdict,
  largeShareOfLiquidity,
  SOLANA_ADDRESS_REGEX,
  summarizeOnchainToken,
} from "@/lib/market/onchain";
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
    const [dataRes, infoRes, { activePolicy }] = await Promise.all([
      coingecko.getOnchainTokenData(address),
      coingecko.getOnchainTokenInfo(address),
      getCommitteeOverview(),
    ]);
    const dataOk = dataRes.status === "available" && dataRes.data !== null;
    const infoOk = infoRes.status === "available" && infoRes.data !== null;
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
    const liquidity = summary.liquidityUsd;
    const { minLiquidityUsd, maxTradeSizeUsd } = activePolicy;
    let liquidityVerdict: Verdict = "unknown";
    let liquidityDetail = "Not reported";
    if (liquidity !== null) {
      liquidityDetail = `$${liquidity.toLocaleString("en-US")}`;
      if (liquidity <= 0 || liquidity < minLiquidityUsd) {
        liquidityVerdict = "block";
        if (minLiquidityUsd > 0) liquidityDetail += ` · policy minimum $${minLiquidityUsd.toLocaleString("en-US")}`;
      } else if (largeShareOfLiquidity(maxTradeSizeUsd, liquidity)) {
        liquidityVerdict = "caution";
        liquidityDetail += ` · a $${maxTradeSizeUsd} trade would take a large share of the pool`;
      } else {
        liquidityVerdict = "pass";
      }
    }
    checks.push({ label: "DEX liquidity", verdict: liquidityVerdict, detail: liquidityDetail });
    checks.push({
      label: "Top 10 holders",
      verdict: holderConcentrationVerdict(summary.top10HolderPct),
      detail: summary.top10HolderPct === null ? "Not reported" : `${summary.top10HolderPct.toFixed(1)}% of supply`,
    });

    const verdict: Verdict = checks.some((c) => c.verdict === "block")
      ? "block"
      : checks.some((c) => c.verdict === "caution")
        ? "caution"
        : checks.some((c) => c.verdict === "unknown")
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
          endpoints: [dataRes.endpointRef, infoRes.endpointRef],
          fetchedAt: [dataRes, infoRes]
            .filter((r) => r.status === "available" && r.data !== null)
            .map((r) => r.observedAt)
            .sort()[0],
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return apiErrorResponse(500, "ERR_UPSTREAM_DATA", error instanceof Error ? error.message : "Token check failed");
  }
}
