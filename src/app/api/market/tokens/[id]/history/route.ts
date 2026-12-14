import { NextResponse } from "next/server";
import { marketCacheHeaders } from "@/lib/http/cache";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { apiErrorResponse, coingeckoIdSchema } from "@/lib/schemas/api";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!coingeckoIdSchema.safeParse(id).success) {
    return apiErrorResponse(400, "ERR_VALIDATION", "Invalid CoinGecko token ID.");
  }

  const url = new URL(request.url);
  const daysRaw = Number(url.searchParams.get("days") ?? "30");
  const days = Number.isFinite(daysRaw) ? Math.min(365, Math.max(1, Math.trunc(daysRaw))) : 30;

  try {
    const chart = await getCoinGeckoClient().getMarketChart(
      id,
      days,
      url.searchParams.get("refresh") === "1"
    );

    return NextResponse.json(
      {
        coingeckoId: id,
        days,
        status: chart.status,
        source: chart.source,
        endpointRef: chart.endpointRef,
        observedAt: chart.observedAt,
        chart: chart.data,
        error: chart.error ?? null,
      },
      { headers: marketCacheHeaders(chart.status === "available") }
    );
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_UPSTREAM_DATA",
      error instanceof Error ? error.message : "Failed to fetch CoinGecko market chart"
    );
  }
}
