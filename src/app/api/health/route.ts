import { NextResponse } from "next/server";
import { healthCacheHeaders } from "@/lib/http/cache";
import { parseServerEnv } from "@/lib/config/env";
import { inspectIntegrationReadiness } from "@/lib/config/startup-diagnostics";
import { getSupabaseServerClient } from "@/lib/db/supabase";
import { getCoinGeckoClient } from "@/lib/market/coingecko";
import {
  checkSolanaRpcHealth,
  createDevnetConnection,
  verifyDevnetGenesisHash,
} from "@/lib/solana/connection";
import type { HealthStatus } from "@/types/domain";

export const dynamic = "force-dynamic";

function sanitizeRpcOrigin(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return "invalid-rpc-url";
  }
}

export async function GET(): Promise<
  NextResponse<HealthStatus | { error: { code: string; message: string } }>
> {
  try {
    const env = parseServerEnv();
    const { configured, client } = getSupabaseServerClient();
    const integrations = inspectIntegrationReadiness();

    let dbStatus: HealthStatus["db"] = "unconfigured";
    if (configured && client) {
      const { error } = await client.from("committees").select("id").limit(1);
      dbStatus = error ? "error" : "ok";
    }

    const connection = createDevnetConnection(env.solanaRpcUrl);
    const [rpcHealth, genesisOk, cgHealth] = await Promise.all([
      checkSolanaRpcHealth(connection),
      verifyDevnetGenesisHash(connection),
      getCoinGeckoClient().ping(),
    ]);

    const payload: HealthStatus = {
      ok: rpcHealth.ok && genesisOk && dbStatus !== "error",
      network: "devnet",
      milestone: 5,
      db: dbStatus,
      solanaRpc: rpcHealth.ok ? "ok" : "error",
      devnetGenesisVerified: genesisOk,
      coingecko: cgHealth.ok ? "ok" : "error",
      details: {
        rpcEndpoint: sanitizeRpcOrigin(env.solanaRpcUrl),
        supabaseConfigured: configured,
        integrations: integrations as unknown as Record<string, unknown>,
      },
      checkedAt: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: payload.ok ? 200 : 503,
      headers: healthCacheHeaders(payload.ok),
    });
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
