// Public, non-user-specific responses: let the CDN serve repeats so CoinGecko quota and
// cold starts are spent once per minute instead of once per visitor. Bodies carry observedAt.
// Upstream failures are not cached, so a CoinGecko outage clears as soon as it recovers.
export function marketCacheHeaders(
  upstreamOk: boolean,
): Record<string, string> {
  return {
    "Cache-Control": upstreamOk
      ? "public, max-age=0, s-maxage=60, stale-while-revalidate=300"
      : "no-store",
  };
}

export function healthCacheHeaders(ok: boolean): Record<string, string> {
  return {
    "Cache-Control": ok
      ? "public, max-age=0, s-maxage=15, stale-while-revalidate=30"
      : "no-store",
  };
}
