import { PublicKey } from "@solana/web3.js";
import { z } from "zod";

const DEVNET_DEFAULT_RPC = "https://api.devnet.solana.com";
const DEVNET_TEST_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

const optionalPubkeySchema = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null))
  .refine(
    (val) => {
      if (!val) return true;
      try {
        new PublicKey(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: "Must be a valid Solana base58 public key" }
  );

const devnetRpcUrlSchema = z
  .string()
  .url()
  .refine((url) => !url.toLowerCase().includes("mainnet"), {
    message: "Mainnet RPC URLs are forbidden; only Solana Devnet is permitted",
  });

const PublicEnvShape = {
  network: z.literal("devnet"),
  rpcUrl: devnetRpcUrlSchema,
  committeeName: z.string().min(1),
  treasuryVaultAddress: optionalPubkeySchema,
  multisigAddress: optionalPubkeySchema,
  restrictedExecutorAddress: optionalPubkeySchema,
  testStablecoinMint: z.string().refine(
    (val) => {
      try {
        new PublicKey(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: "NEXT_PUBLIC_TEST_STABLECOIN_MINT must be a valid Solana public key" }
  ),
  supabaseUrl: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine(
      (v) => {
        if (!v) return true;
        try {
          const parsed = new URL(v);
          return parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
          return false;
        }
      },
      { message: "NEXT_PUBLIC_SUPABASE_URL must be a valid HTTP(S) URL" }
    ),
};

const PublicEnvSchema = z.object(PublicEnvShape);

const ServerEnvSchema = z.object({
  ...PublicEnvShape,
  solanaRpcUrl: devnetRpcUrlSchema,
  supabaseServiceRoleKey: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export type PublicEnv = z.infer<typeof PublicEnvSchema>;
export type ServerEnv = z.infer<typeof ServerEnvSchema>;

function rawPublicInput(env: Record<string, string | undefined>) {
  return {
    network: env.NEXT_PUBLIC_SOLANA_NETWORK || "devnet",
    rpcUrl: env.NEXT_PUBLIC_SOLANA_RPC_URL || DEVNET_DEFAULT_RPC,
    committeeName: env.NEXT_PUBLIC_COMMITTEE_NAME || "Devnet Alpha Committee",
    treasuryVaultAddress: env.NEXT_PUBLIC_TREASURY_VAULT_ADDRESS,
    multisigAddress: env.NEXT_PUBLIC_MULTISIG_ADDRESS,
    restrictedExecutorAddress: env.NEXT_PUBLIC_RESTRICTED_EXECUTOR_ADDRESS,
    testStablecoinMint: env.NEXT_PUBLIC_TEST_STABLECOIN_MINT || DEVNET_TEST_USDC_MINT,
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
  };
}

export function parsePublicEnv(env: Record<string, string | undefined> = process.env): PublicEnv {
  return PublicEnvSchema.parse(rawPublicInput(env));
}

export function parseServerEnv(env: Record<string, string | undefined> = process.env): ServerEnv {
  const rawPub = rawPublicInput(env);
  return ServerEnvSchema.parse({
    ...rawPub,
    solanaRpcUrl: env.SOLANA_RPC_URL || rawPub.rpcUrl,
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  });
}
