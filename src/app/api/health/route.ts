import { NextResponse } from "next/server";
import { parseServerEnv } from "@/lib/config/env";
import { getSupabaseServerClient } from "@/lib/db/supabase";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import { checkSolanaRpcHealth, createDevnetConnection } from "@/lib/solana/connection";
import type { HealthStatus } from "@/types/domain";

export const dynamic = "force-dynamic";

function sanitizeRpcOrigin(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return "invalid-rpc-url";
  }
}

export async function GET(): Promise<NextResponse<HealthStatus | { error: { code: string; message: string } }>> {
  try {
    const env = parseServerEnv();
    const { configured, client } = getSupabaseServerClient();

    let dbStatus: HealthStatus["db"] = "unconfigured";
    if (configured && client) {
      const { error } = await client.from("committees").select("id").limit(1);
      dbStatus = error ? "error" : "ok";
    }

    const [rpcHealth, cgHealth] = await Promise.all([
      checkSolanaRpcHealth(createDevnetConnection(env.solanaRpcUrl)),
      getCoinGeckoClient().ping(),
    ]);

    const payload: HealthStatus = {
      ok: rpcHealth.ok && dbStatus !== "error",
      network: "devnet",
      milestone: 2,
      db: dbStatus,
      solanaRpc: rpcHealth.ok ? "ok" : "error",
      coingecko: cgHealth.ok ? "ok" : "error",
      details: {
        rpcEndpoint: sanitizeRpcOrigin(env.solanaRpcUrl),
        supabaseConfigured: configured,
      },
      checkedAt: new Date().toISOString(),
    };

    return NextResponse.json(payload, { status: payload.ok ? 200 : 503 });
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "ERR_HEALTH_CHECK",
          message: error instanceof Error ? error.message : "Health check failed",
        },
      },
      { status: 500 }
    );
  }
}
