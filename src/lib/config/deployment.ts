type Env = Record<string, string | undefined>;

export function isProductionRuntime(env: Env = process.env): boolean {
  return env.NODE_ENV === "production";
}

/**
 * The in-memory preview store is per-process: on serverless hosts it is wiped between
 * requests and single-use nonces are not shared across instances. Production must use
 * Supabase unless an operator explicitly opts into an ephemeral demo.
 */
export function inMemoryStoreAllowed(env: Env = process.env): boolean {
  return !isProductionRuntime(env) || env.ALLOW_IN_MEMORY_STORE === "true";
}

export function supabaseEnvConfigured(env: Env = process.env): boolean {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}
