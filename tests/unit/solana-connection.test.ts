import { describe, expect, it } from "vitest";
import { LAMPORTS_PER_SOL, type Connection } from "@solana/web3.js";
import { fetchTreasurySnapshot, inspectDevnetVault } from "@/lib/solana/connection";

const STABLECOIN_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const VALID_VAULT = "So11111111111111111111111111111111111111112";

describe("Solana Devnet vault inspection", () => {
  it("marks null or bootstrap placeholder addresses as unconfigured", async () => {
    const fakeConnection = {} as Connection;
    const nullResult = await inspectDevnetVault(fakeConnection, "Main", null, [], STABLECOIN_MINT);
    expect(nullResult.rpcStatus).toBe("unconfigured");
    expect(nullResult.configured).toBe(false);
    expect(nullResult.solBalance).toBeNull();

    const placeholderResult = await inspectDevnetVault(
      fakeConnection,
      "Main",
      "11111111111111111111111111111111",
      [],
      STABLECOIN_MINT
    );
    expect(placeholderResult.rpcStatus).toBe("unconfigured");
  });

  it("reads SOL and SPL token balances without inventing non-stablecoin USD values", async () => {
    const fakeConnection = {
      getBalance: async () => 2.5 * LAMPORTS_PER_SOL,
      getParsedTokenAccountsByOwner: async () => ({
        context: { slot: 1 },
        value: [
          {
            account: {
              data: {
                parsed: {
                  info: {
                    mint: STABLECOIN_MINT,
                    tokenAmount: { uiAmount: 250, decimals: 6 },
                  },
                },
              },
            },
          },
          {
            account: {
              data: {
                parsed: {
                  info: {
                    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                    tokenAmount: { uiAmount: 10, decimals: 6 },
                  },
                },
              },
            },
          },
        ],
      }),
    } as unknown as Connection;

    const snapshot = await fetchTreasurySnapshot({
      multisigVaultAddress: VALID_VAULT,
      restrictedExecutorAddress: null,
      stablecoinMint: STABLECOIN_MINT,
      knownTokens: [{ symbol: "tUSDC", mint: STABLECOIN_MINT, coingeckoId: "usd-coin" }],
      connection: fakeConnection,
    });

    expect(snapshot.multisigVault.rpcStatus).toBe("ok");
    expect(snapshot.multisigVault.solBalance).toBe(2.5);
    expect(snapshot.availableStablecoinBalance).toBe(250);
    expect(snapshot.multisigVault.tokens[0]?.priceStatus).toBe("available");
    expect(snapshot.multisigVault.tokens[1]?.usdValue).toBeNull();
    expect(snapshot.multisigVault.tokens[1]?.priceStatus).toBe("unavailable");
    expect(snapshot.restrictedExecutionAccount.enabled).toBe(false);
  });

  it("aggregates multiple SPL token accounts for the same mint", async () => {
    const fakeConnection = {
      getBalance: async () => 1 * LAMPORTS_PER_SOL,
      getParsedTokenAccountsByOwner: async () => ({
        context: { slot: 1 },
        value: [
          {
            account: {
              data: {
                parsed: {
                  info: {
                    mint: STABLECOIN_MINT,
                    tokenAmount: { uiAmount: 40, decimals: 6 },
                  },
                },
              },
            },
          },
          {
            account: {
              data: {
                parsed: {
                  info: {
                    mint: STABLECOIN_MINT,
                    tokenAmount: { uiAmount: 60, decimals: 6 },
                  },
                },
              },
            },
          },
        ],
      }),
    } as unknown as Connection;

    const result = await inspectDevnetVault(fakeConnection, "Main", VALID_VAULT, [], STABLECOIN_MINT);
    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0]?.amount).toBe(100);
    expect(result.tokens[0]?.usdValue).toBe(100);
  });

  it("handles RPC errors without throwing or faking balances", async () => {
    const failingConnection = {
      getBalance: async () => {
        throw new Error("Devnet RPC timeout");
      },
      getParsedTokenAccountsByOwner: async () => ({ context: { slot: 1 }, value: [] }),
    } as unknown as Connection;

    const result = await inspectDevnetVault(failingConnection, "Main", VALID_VAULT, [], STABLECOIN_MINT);
    expect(result.rpcStatus).toBe("error");
    expect(result.errorMessage).toContain("Devnet RPC timeout");
    expect(result.solBalance).toBeNull();
  });
});
