import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { parseServerEnv } from "@/lib/config/env";
import type { ApprovedTokenConfig, TokenBalance, TreasurySnapshot, VaultSnapshot } from "@/types/domain";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

export function createDevnetConnection(rpcUrl?: string): Connection {
  const env = parseServerEnv();
  return new Connection(rpcUrl ?? env.solanaRpcUrl, {
    commitment: "confirmed",
  });
}

export async function checkSolanaRpcHealth(connection: Connection): Promise<{ ok: boolean; error?: string }> {
  try {
    await connection.getSlot("confirmed");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown Solana RPC error",
    };
  }
}

function isValidPubkey(value: string | null): value is string {
  if (!value) return false;
  try {
    const key = new PublicKey(value);
    // Reject the all-zeros system program address used only as DB bootstrap placeholder
    return key.toBase58() !== "11111111111111111111111111111111";
  } catch {
    return false;
  }
}

export async function inspectDevnetVault(
  connection: Connection,
  label: string,
  address: string | null,
  knownTokens: ApprovedTokenConfig[],
  stablecoinMint: string
): Promise<VaultSnapshot> {
  if (!isValidPubkey(address)) {
    return {
      label,
      address,
      configured: false,
      rpcStatus: "unconfigured",
      solBalance: null,
      tokens: [],
      totalUsd: null,
    };
  }

  try {
    const owner = new PublicKey(address);
    const [lamports, tokenAccounts] = await Promise.all([
      connection.getBalance(owner, "confirmed"),
      connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, "confirmed"),
    ]);

    const symbolByMint = new Map<string, string>();
    for (const token of knownTokens) {
      symbolByMint.set(token.mint, token.symbol);
    }
    if (!symbolByMint.has(stablecoinMint)) {
      symbolByMint.set(stablecoinMint, "tUSDC");
    }

    const byMint = new Map<string, TokenBalance>();
    for (const account of tokenAccounts.value) {
      const parsed = account.account.data.parsed as {
        info?: {
          mint?: string;
          tokenAmount?: { uiAmount?: number | null; decimals?: number };
        };
      };
      const mint = parsed.info?.mint ?? "unknown";
      const amount = parsed.info?.tokenAmount?.uiAmount ?? 0;
      const decimals = parsed.info?.tokenAmount?.decimals ?? 0;
      const isTestStablecoin = mint === stablecoinMint;

      const existing = byMint.get(mint);
      if (existing) {
        const nextAmount = existing.amount + amount;
        existing.amount = nextAmount;
        existing.usdValue = isTestStablecoin ? nextAmount : null;
      } else {
        byMint.set(mint, {
          mint,
          symbol: symbolByMint.get(mint) ?? `${mint.slice(0, 4)}...${mint.slice(-4)}`,
          amount,
          decimals,
          // Only stablecoin peg is known 1:1 without CoinGecko feed (CoinGecko integration lands in Milestone 2)
          usdValue: isTestStablecoin ? amount : null,
          priceStatus: isTestStablecoin ? "available" : "unavailable",
        });
      }
    }

    const tokens: TokenBalance[] = Array.from(byMint.values());

    const stablecoinUsd = tokens
      .filter((t) => t.mint === stablecoinMint && t.usdValue !== null)
      .reduce((sum, t) => sum + (t.usdValue ?? 0), 0);

    return {
      label,
      address,
      configured: true,
      rpcStatus: "ok",
      solBalance: lamports / LAMPORTS_PER_SOL,
      tokens,
      totalUsd: tokens.some((t) => t.mint === stablecoinMint) ? stablecoinUsd : null,
    };
  } catch (error) {
    return {
      label,
      address,
      configured: true,
      rpcStatus: "error",
      errorMessage: error instanceof Error ? error.message : "Failed to inspect Devnet account",
      solBalance: null,
      tokens: [],
      totalUsd: null,
    };
  }
}

export async function fetchTreasurySnapshot(params: {
  multisigVaultAddress: string | null;
  restrictedExecutorAddress: string | null;
  stablecoinMint: string;
  knownTokens: ApprovedTokenConfig[];
  connection?: Connection;
}): Promise<TreasurySnapshot> {
  const connection = params.connection ?? createDevnetConnection();

  const [multisigVault, restrictedAccount] = await Promise.all([
    inspectDevnetVault(
      connection,
      "Shared Squads Multisig Vault",
      params.multisigVaultAddress,
      params.knownTokens,
      params.stablecoinMint
    ),
    inspectDevnetVault(
      connection,
      "Restricted Small-Trade Execution Account",
      params.restrictedExecutorAddress,
      params.knownTokens,
      params.stablecoinMint
    ),
  ]);

  const stablecoinTokens = [
    ...multisigVault.tokens.filter((t) => t.mint === params.stablecoinMint),
    ...restrictedAccount.tokens.filter((t) => t.mint === params.stablecoinMint),
  ];

  const availableStablecoinBalance =
    multisigVault.rpcStatus === "ok" || restrictedAccount.rpcStatus === "ok"
      ? stablecoinTokens.reduce((sum, t) => sum + t.amount, 0)
      : null;

  return {
    network: "devnet",
    multisigVault,
    restrictedExecutionAccount: {
      ...restrictedAccount,
      enabled: Boolean(restrictedAccount.configured),
    },
    availableStablecoinBalance,
    observedAt: new Date().toISOString(),
  };
}
