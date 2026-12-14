import { NextResponse } from "next/server";
import { marketCacheHeaders } from "@/lib/http/cache";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { inspectSolanaTokenOnDevnet } from "@/lib/market/solana-token";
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

  try {
    const url = new URL(request.url);
    const forceRefresh = url.searchParams.get("refresh") === "1";
    const detail = await getCoinGeckoClient().getCoinDetail(id, forceRefresh);

    const solanaMint = detail.data?.platforms?.solana ?? null;
    const onchainToken = solanaMint
      ? await inspectSolanaTokenOnDevnet({ mintAddress: solanaMint })
      : null;

    return NextResponse.json(
      {
        coingeckoId: id,
        status: detail.status,
        source: detail.source,
        endpointRef: detail.endpointRef,
        observedAt: detail.observedAt,
        token: detail.data,
        onchainToken,
        error: detail.error ?? null,
      },
      { headers: marketCacheHeaders(detail.status === "available") }
    );
  } catch (error) {
    return apiErrorResponse(
      500,
      "ERR_UPSTREAM_DATA",
      error instanceof Error ? error.message : "Failed to fetch CoinGecko token details"
    );
  }
}
