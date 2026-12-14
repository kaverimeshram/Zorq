import { NextResponse } from "next/server";
import { parseServerEnv } from "@/lib/config/env";
import { getSupabaseServerClient } from "@/lib/db/supabase";
import { checkSolanaRpcHealth, createDevnetConnection } from "@/lib/solana/connection";
import type { HealthStatus } from "@/types/domain";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse<HealthStatus>> {
  const env = parseServerEnv();
  const { configured, client } = getSupabaseServerClient();

  let dbStatus: HealthStatus["db"] = "unconfigured";
  if (configured && client) {
    const { error } = await client.from("committees").select("id").limit(1);
    dbStatus = error ? "error" : "ok";
  }

  const rpcHealth = await checkSolanaRpcHealth(createDevnetConnection(env.solanaRpcUrl));

  const payload: HealthStatus = {
    ok: rpcHealth.ok && dbStatus !== "error",
    network: "devnet",
    milestone: 1,
    db: dbStatus,
    solanaRpc: rpcHealth.ok ? "ok" : "error",
    details: {
      rpcEndpoint: env.solanaRpcUrl,
      supabaseConfigured: configured,
    },
    checkedAt: new Date().toISOString(),
  };

  return NextResponse.json(payload, { status: payload.ok ? 200 : 503 });
}
