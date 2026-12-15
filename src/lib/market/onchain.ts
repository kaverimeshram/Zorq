import type { OnchainTokenData, OnchainTokenInfo } from "@/lib/schemas/market";

export const SOLANA_ADDRESS_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type AuthorityFlag = "yes" | "no" | null;

export function holderConcentrationVerdict(top10Pct: number | null) {
  if (top10Pct === null) return "unknown";
  if (top10Pct >= 60) return "block";
  return top10Pct >= 40 ? "caution" : "pass";
}

export function largeShareOfLiquidity(amountUsd: number, liquidityUsd: number) {
  return liquidityUsd > 0 && (amountUsd / liquidityUsd) * 100 > 2;
}

export interface OnchainPoolSummary {
  address: string;
  name: string | null;
  reserveUsd: number | null;
}

export interface OnchainTokenSummary {
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  fdvUsd: number | null;
  priceUsd: number | null;
  topPools: OnchainPoolSummary[];
  top10HolderPct: number | null;
  holderCount: number | null;
  holderDistribution: Record<string, number | null> | null;
  mintAuthority: AuthorityFlag;
  freezeAuthority: AuthorityFlag;
  isHoneypot: AuthorityFlag;
  gtScore: number | null;
  gtVerified: boolean | null;
  developerHoldingPct: number | null;
}

export function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function toFlag(value: unknown): AuthorityFlag {
  if (value === true) return "yes";
  if (value === false) return "no";
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return v === "yes" ? "yes" : v === "no" ? "no" : null;
}

const round2 = (n: number | null) => (n === null ? null : Number(n.toFixed(2)));

export function summarizeOnchainToken(
  data: OnchainTokenData | null,
  info: OnchainTokenInfo | null
): OnchainTokenSummary {
  const attrs = data?.data.attributes;
  const infoAttrs = info?.data.attributes;
  const distribution = infoAttrs?.holders?.distribution_percentage ?? null;

  const topPools: OnchainPoolSummary[] = (data?.included ?? [])
    .filter((item) => item.type === "pool")
    .map((pool) => ({
      address: pool.attributes.address ?? pool.id.replace(/^solana_/, ""),
      name: pool.attributes.name ?? null,
      reserveUsd: round2(toFiniteNumber(pool.attributes.reserve_in_usd)),
    }))
    .slice(0, 5);

  return {
    liquidityUsd: round2(toFiniteNumber(attrs?.total_reserve_in_usd)),
    volume24hUsd: round2(toFiniteNumber(attrs?.volume_usd?.h24)),
    fdvUsd: round2(toFiniteNumber(attrs?.fdv_usd)),
    priceUsd: toFiniteNumber(attrs?.price_usd),
    topPools,
    top10HolderPct: round2(toFiniteNumber(distribution?.top_10)),
    holderCount: toFiniteNumber(infoAttrs?.holders?.count),
    holderDistribution: distribution
      ? Object.fromEntries(Object.entries(distribution).map(([k, v]) => [k, round2(toFiniteNumber(v))]))
      : null,
    mintAuthority: toFlag(infoAttrs?.mint_authority),
    freezeAuthority: toFlag(infoAttrs?.freeze_authority),
    isHoneypot: toFlag(infoAttrs?.is_honeypot),
    gtScore: round2(toFiniteNumber(infoAttrs?.gt_score)),
    gtVerified: infoAttrs?.gt_verified ?? null,
    developerHoldingPct: round2(toFiniteNumber(infoAttrs?.developer_holding_percentage)),
  };
}

export function describeSecuritySignals(summary: OnchainTokenSummary): string[] {
  const label = (flag: AuthorityFlag) => flag ?? "unknown";
  const signals = [
    `Mint authority active: ${label(summary.mintAuthority)}`,
    `Freeze authority active: ${label(summary.freezeAuthority)}`,
    `Honeypot: ${label(summary.isHoneypot)}`,
  ];
  if (summary.gtScore !== null) {
    signals.push(`GeckoTerminal trust score: ${summary.gtScore}/100${summary.gtVerified ? " (GT verified)" : ""}`);
  }
  if (summary.developerHoldingPct !== null) {
    signals.push(`Developer wallet holds ${summary.developerHoldingPct}% of supply`);
  }
  signals.push("No third-party smart-contract audit is verified by this data.");
  return signals;
}
