import { NextResponse } from "next/server";
import { marketCacheHeaders } from "@/lib/http/cache";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { apiErrorResponse } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim() ?? "";
  if (!query || query.length > 80) {
    return apiErrorResponse(
      400,
      "ERR_VALIDATION",
      "Query parameter `q` must be between 1 and 80 characters."
    );
  }

  try {
    const res = await getCoinGeckoClient().searchCoins(query, url.searchParams.get("refresh") === "1");
    return NextResponse.json(
      {
        source: res.source,
        endpointRef: res.endpointRef,
        status: res.status,
        observedAt: res.observedAt,
        coins: res.data ?? [],
        error: res.error ?? null,
      },
      { headers: marketCacheHeaders(res.status === "available") }
    );
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_UPSTREAM_DATA",
      error instanceof Error ? error.message : "Failed to search CoinGecko tokens"
    );
  }
}
