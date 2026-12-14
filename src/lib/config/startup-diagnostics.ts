import { parseServerEnv } from "@/lib/config/env";
import { loadRestrictedExecutorKeypair } from "@/lib/solana/executor";

export interface SubsystemReadiness {
  status: "configured" | "missing" | "invalid";
  missingVars: string[];
  detail: string;
}

export interface IntegrationReadinessReport {
  checkedAt: string;
  supabase: SubsystemReadiness;
  coingecko: SubsystemReadiness;
  ai: SubsystemReadiness;
  solanaDevnet: SubsystemReadiness;
  squadsMultisig: SubsystemReadiness;
  restrictedExecutor: SubsystemReadiness;
}

/**
 * Inspects startup environment readiness without logging or returning secrets.
 */
export function inspectIntegrationReadiness(
  rawEnv: Record<string, string | undefined> = process.env
): IntegrationReadinessReport {
  const checkedAt = new Date().toISOString();

  let env: ReturnType<typeof parseServerEnv> | null = null;
  let envError: string | null = null;
  try {
    env = parseServerEnv(rawEnv);
  } catch (err) {
    envError = err instanceof Error ? err.message : "Invalid environment configuration";
  }

  const supabaseMissing: string[] = [];
  if (!rawEnv.NEXT_PUBLIC_SUPABASE_URL?.trim()) supabaseMissing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!rawEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) supabaseMissing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!rawEnv.SUPABASE_SERVICE_ROLE_KEY?.trim()) supabaseMissing.push("SUPABASE_SERVICE_ROLE_KEY");

  const supabase: SubsystemReadiness =
    supabaseMissing.length > 0
      ? {
          status: "missing",
          missingVars: supabaseMissing,
          detail: "Running in in-memory preview mode until Supabase env vars are provided.",
        }
      : {
          status: "configured",
          missingVars: [],
          detail: "Supabase URL and server-only service role key present.",
        };

  const cgHasKey = Boolean(rawEnv.COINGECKO_API_KEY?.trim());
  const coingecko: SubsystemReadiness = envError
    ? {
        status: "invalid",
        missingVars: [],
        detail: envError,
      }
    : {
        status: cgHasKey ? "configured" : "missing",
        missingVars: cgHasKey ? [] : ["COINGECKO_API_KEY"],
        detail: cgHasKey
          ? `CoinGecko key present (isPro=${env?.coingeckoIsPro ?? false}).`
          : "No COINGECKO_API_KEY set; public Demo endpoint fallback is rate-limited.",
      };

  const hasOpenAi = Boolean(rawEnv.OPENAI_API_KEY?.trim());
  const hasAnthropic = Boolean(rawEnv.ANTHROPIC_API_KEY?.trim());
  const hasGemini = Boolean(rawEnv.GEMINI_API_KEY?.trim());
  const configuredProviders = [
    hasOpenAi ? "openai" : null,
    hasAnthropic ? "anthropic" : null,
    hasGemini ? "gemini" : null,
  ].filter(Boolean);

  const ai: SubsystemReadiness =
    configuredProviders.length > 0
      ? {
          status: "configured",
          missingVars: [],
          detail: `Configured AI providers: ${configuredProviders.join(", ")} (mode=${env?.committeeLlmMode ?? "auto"}).`,
        }
      : {
          status: "missing",
          missingVars: ["OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY"],
          detail: "No LLM API key set; deterministic evidence mode active.",
        };

  const solMissing: string[] = [];
  if (!rawEnv.NEXT_PUBLIC_TREASURY_VAULT_ADDRESS?.trim()) {
    solMissing.push("NEXT_PUBLIC_TREASURY_VAULT_ADDRESS");
  }
  const solanaDevnet: SubsystemReadiness = envError
    ? {
        status: "invalid",
        missingVars: solMissing,
        detail: envError,
      }
    : solMissing.length > 0
      ? {
          status: "missing",
          missingVars: solMissing,
          detail: "Devnet RPC URL ready, but treasury vault address is unset.",
        }
      : {
          status: "configured",
          missingVars: [],
          detail: "Devnet RPC endpoint and treasury vault public key configured.",
        };

  const squadsAddress = rawEnv.NEXT_PUBLIC_MULTISIG_ADDRESS?.trim();
  const squadsMultisig: SubsystemReadiness = !squadsAddress
    ? {
        status: "missing",
        missingVars: ["NEXT_PUBLIC_MULTISIG_ADDRESS"],
        detail: "Squads v4 Multisig PDA is not configured.",
      }
    : envError
      ? {
          status: "invalid",
          missingVars: [],
          detail: "Invalid NEXT_PUBLIC_MULTISIG_ADDRESS public key.",
        }
      : {
          status: "configured",
          missingVars: [],
          detail: `Squads PDA configured (${squadsAddress.slice(0, 6)}...); live on-chain state requires Devnet RPC.`,
        };

  let restrictedExecutor: SubsystemReadiness;
  if (!rawEnv.DEVNET_SMALL_EXECUTOR_SECRET?.trim()) {
    restrictedExecutor = {
      status: "missing",
      missingVars: ["DEVNET_SMALL_EXECUTOR_SECRET"],
      detail: "Restricted small-trade Devnet signer is unconfigured.",
    };
  } else {
    try {
      const kp = loadRestrictedExecutorKeypair(rawEnv.DEVNET_SMALL_EXECUTOR_SECRET.trim());
      if (
        kp &&
        env?.treasuryVaultAddress &&
        kp.publicKey.toBase58() === env.treasuryVaultAddress
      ) {
        restrictedExecutor = {
          status: "invalid",
          missingVars: [],
          detail:
            "SECURITY VIOLATION: Restricted executor keypair matches NEXT_PUBLIC_TREASURY_VAULT_ADDRESS.",
        };
      } else {
        restrictedExecutor = {
          status: "configured",
          missingVars: [],
          detail: kp
            ? `Isolated Devnet small-trade signer loaded (${kp.publicKey.toBase58().slice(0, 6)}...).`
            : "Restricted keypair unconfigured.",
        };
      }
    } catch {
      restrictedExecutor = {
        status: "invalid",
        missingVars: [],
        detail: "DEVNET_SMALL_EXECUTOR_SECRET is malformed (secret redacted).",
      };
    }
  }

  return {
    checkedAt,
    supabase,
    coingecko,
    ai,
    solanaDevnet,
    squadsMultisig,
    restrictedExecutor,
  };
}
