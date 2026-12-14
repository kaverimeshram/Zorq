import { NextResponse } from "next/server";
import { marketCacheHeaders } from "@/lib/http/cache";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const idsParam = url.searchParams.get("ids");
    const category = url.searchParams.get("category") ?? "solana-ecosystem";
    const perPageRaw = Number(url.searchParams.get("perPage") ?? "20");
    const perPage = Number.isFinite(perPageRaw)
      ? Math.min(50, Math.max(1, Math.trunc(perPageRaw)))
      : 20;
    const forceRefresh = url.searchParams.get("refresh") === "1";

    const cg = getCoinGeckoClient();
    const [markets, trending] = await Promise.all([
      cg.getMarkets({
        ids: idsParam ? idsParam.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
        category: idsParam ? undefined : category,
        perPage,
        forceRefresh,
      }),
      cg.getTrending(forceRefresh),
    ]);

    return NextResponse.json(
      {
        source: "coingecko",
        markets: markets.data ?? [],
        marketsStatus: markets.status,
        marketsObservedAt: markets.observedAt,
        marketsError: markets.error ?? null,
        trending: trending.data ?? [],
        trendingStatus: trending.status,
        trendingObservedAt: trending.observedAt,
      },
      { headers: marketCacheHeaders(markets.status === "available") }
    );
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_UPSTREAM_DATA",
      error instanceof Error ? error.message : "Failed to fetch CoinGecko market listings"
    );
  }
}
