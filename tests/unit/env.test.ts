import { describe, expect, it } from "vitest";
import { parsePublicEnv, parseServerEnv } from "@/lib/config/env";

describe("Devnet environment validation", () => {
  it("defaults to Solana Devnet with no required secrets", () => {
    const pub = parsePublicEnv({});
    expect(pub.network).toBe("devnet");
    expect(pub.rpcUrl).toBe("https://api.devnet.solana.com");
    expect(pub.treasuryVaultAddress).toBeNull();
  });

  it("rejects mainnet network configuration", () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SOLANA_NETWORK: "mainnet-beta",
      })
    ).toThrow();
  });

  it("rejects mainnet RPC URLs on both public and server env", () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SOLANA_RPC_URL: "https://api.mainnet-beta.solana.com",
      })
    ).toThrow(/Mainnet RPC URLs are forbidden/);

    expect(() =>
      parseServerEnv({
        SOLANA_RPC_URL: "https://mainnet.helius-rpc.com",
      })
    ).toThrow(/Mainnet RPC URLs are forbidden/);
  });

  it("rejects invalid Solana base58 addresses and malformed Supabase URLs", () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_TREASURY_VAULT_ADDRESS: "not-a-valid-solana-pubkey",
      })
    ).toThrow();

    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: "not-a-url",
      })
    ).toThrow();
  });

  it("accepts valid Devnet vault address", () => {
    const validKey = "So11111111111111111111111111111111111111112";
    const pub = parsePublicEnv({
      NEXT_PUBLIC_TREASURY_VAULT_ADDRESS: validKey,
    });
    expect(pub.treasuryVaultAddress).toBe(validKey);
  });
});
