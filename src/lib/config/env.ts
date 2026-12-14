import { z } from "zod";
import {
  PublicEnvShape,
  devnetRpcUrlSchema,
  optionalPubkeySchema,
  parsePublicEnv,
  rawPublicInput,
  type PublicEnv,
} from "@/lib/config/public-env";

const COINGECKO_DEFAULT_BASE_URL = "https://api.coingecko.com/api/v3";

const optionalNonEmptyString = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine(
    (url) => {
      try {
        const parsed = new URL(url);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use HTTP or HTTPS protocol" }
  );

const ServerEnvSchema = z.object({
  ...PublicEnvShape,
  solanaRpcUrl: devnetRpcUrlSchema,
  supabaseServiceRoleKey: optionalNonEmptyString,
  coingeckoApiKey: optionalNonEmptyString,
  coingeckoApiBaseUrl: httpUrlSchema,
  coingeckoIsPro: z.boolean(),
  committeeLlmMode: z.enum(["auto", "deterministic", "openai", "anthropic", "gemini"]),
  allowAiProviderFallback: z.boolean(),
  openaiApiKey: optionalNonEmptyString,
  openaiBaseUrl: httpUrlSchema,
  openaiModelId: optionalNonEmptyString,
  anthropicApiKey: optionalNonEmptyString,
  geminiApiKey: optionalNonEmptyString,
  scoutModelId: optionalNonEmptyString,
  analystModelId: optionalNonEmptyString,
  riskModelId: optionalNonEmptyString,
  treasurerModelId: optionalNonEmptyString,
  devnetSmallExecutorSecret: optionalNonEmptyString,
  sandboxFeePayerSecret: optionalNonEmptyString,
  devnetEscrowRecipient: optionalPubkeySchema,
  squadsSpendingLimitAddress: optionalPubkeySchema,
  squadsChairSpendingLimitAddress: optionalPubkeySchema,
  bootstrapChairWallet: optionalPubkeySchema,
  devnetAmmApiUrl: httpUrlSchema,
});

export type { PublicEnv };
export type ServerEnv = z.infer<typeof ServerEnvSchema>;
export { parsePublicEnv };

export function parseServerEnv(env: Record<string, string | undefined> = process.env): ServerEnv {
  const rawPub = rawPublicInput(env);
  const rawLlmMode = env.COMMITTEE_LLM_MODE?.trim().toLowerCase();
  const committeeLlmMode =
    rawLlmMode === "deterministic" ||
    rawLlmMode === "openai" ||
    rawLlmMode === "anthropic" ||
    rawLlmMode === "gemini"
      ? rawLlmMode
      : "auto";

  return ServerEnvSchema.parse({
    ...rawPub,
    solanaRpcUrl: env.SOLANA_RPC_URL || rawPub.rpcUrl,
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    coingeckoApiKey: env.COINGECKO_API_KEY,
    coingeckoApiBaseUrl: env.COINGECKO_API_BASE_URL || COINGECKO_DEFAULT_BASE_URL,
    coingeckoIsPro: env.COINGECKO_IS_PRO === "true",
    committeeLlmMode,
    allowAiProviderFallback: env.ALLOW_AI_PROVIDER_FALLBACK === "true",
    openaiApiKey: env.OPENAI_API_KEY,
    openaiBaseUrl: (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    openaiModelId: env.OPENAI_MODEL_ID,
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    geminiApiKey: env.GEMINI_API_KEY,
    scoutModelId: env.SCOUT_MODEL_ID,
    analystModelId: env.ANALYST_MODEL_ID,
    riskModelId: env.RISK_MODEL_ID,
    treasurerModelId: env.TREASURER_MODEL_ID,
    devnetSmallExecutorSecret: env.DEVNET_SMALL_EXECUTOR_SECRET,
    sandboxFeePayerSecret: env.SANDBOX_FEE_PAYER_SECRET,
    devnetEscrowRecipient: env.DEVNET_ESCROW_RECIPIENT,
    squadsSpendingLimitAddress: env.SQUADS_SPENDING_LIMIT_ADDRESS,
    squadsChairSpendingLimitAddress: env.SQUADS_CHAIR_SPENDING_LIMIT_ADDRESS,
    bootstrapChairWallet: env.BOOTSTRAP_CHAIR_WALLET,
    devnetAmmApiUrl: env.DEVNET_AMM_API_URL || "https://api-v3-devnet.raydium.io",
  });
}
