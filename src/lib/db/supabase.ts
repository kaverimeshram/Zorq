import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parseServerEnv } from "@/lib/config/env";

export interface SupabaseStatus {
  configured: boolean;
  client: SupabaseClient | null;
}

export function getSupabaseServerClient(): SupabaseStatus {
  const env = parseServerEnv();
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
    return { configured: false, client: null };
  }

  const client = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return { configured: true, client };
}
