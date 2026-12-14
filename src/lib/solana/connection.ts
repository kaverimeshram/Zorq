import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { parseServerEnv } from "@/lib/config/env";
import type { ApprovedTokenConfig, TokenBalance, TreasurySnapshot, VaultSnapshot } from "@/types/domain";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
export const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export function sanitizeRpcErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : fallback;
  return raw.replace(/(https?:\/\/[^\s?#]+)\?[^\s#]+/gi, "$1?[redacted]");
}

export async function verifyDevnetGenesisHash(connection: Connection): Promise<boolean> {
  try {
    const hash = await connection.getGenesisHash();
    return hash === DEVNET_GENESIS_HASH;
  } catch {
    return false;
  }
}

const RPC_REQUEST_TIMEOUT_MS = 10_000;

// Public Devnet RPCs can hang; bound every request so a stalled node can't stall page renders.
const timedFetch: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(RPC_REQUEST_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
};

export function createDevnetConnection(rpcUrl?: string): Connection {
  const env = parseServerEnv();
  return new Connection(rpcUrl ?? env.solanaRpcUrl, {
    commitment: "confirmed",
    fetch: timedFetch,
  });
}

export async function checkSolanaRpcHealth(connection: Connection): Promise<{ ok: boolean; error?: string }> {
  try {
    await connection.getSlot("confirmed");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: sanitizeRpcErrorMessage(error, "Unknown Solana RPC error"),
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
  stablecoinMint: string,
  usdPricesByCoingeckoId?: Record<string, number>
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
    const cgIdByMint = new Map<string, string>();
    for (const token of knownTokens) {
      symbolByMint.set(token.mint, token.symbol);
      cgIdByMint.set(token.mint, token.coingeckoId);
    }
    if (!symbolByMint.has(stablecoinMint)) {
      symbolByMint.set(stablecoinMint, "tUSDC");
    }

    const resolveTokenPrice = (mint: string): { usdValue: number | null; status: "available" | "unavailable" } => {
      if (mint === stablecoinMint) return { usdValue: 1, status: "available" };
      const cgId = cgIdByMint.get(mint);
      const px = cgId ? usdPricesByCoingeckoId?.[cgId] : undefined;
      if (typeof px === "number" && px > 0) {
        return { usdValue: px, status: "available" };
      }
      return { usdValue: null, status: "unavailable" };
    };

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
      const unitPrice = resolveTokenPrice(mint);

      const existing = byMint.get(mint);
      if (existing) {
        const nextAmount = existing.amount + amount;
        existing.amount = nextAmount;
        existing.usdValue = unitPrice.usdValue !== null ? nextAmount * unitPrice.usdValue : null;
      } else {
        byMint.set(mint, {
          mint,
          symbol: symbolByMint.get(mint) ?? `${mint.slice(0, 4)}...${mint.slice(-4)}`,
          amount,
          decimals,
          usdValue: unitPrice.usdValue !== null ? amount * unitPrice.usdValue : null,
          priceStatus: unitPrice.status,
        });
      }
    }

    const solBalance = lamports / LAMPORTS_PER_SOL;
    const solCgPrice = usdPricesByCoingeckoId?.["solana"];
    if (typeof solCgPrice === "number" && solCgPrice > 0 && solBalance > 0) {
      const existingWrapped = byMint.get(WRAPPED_SOL_MINT);
      if (!existingWrapped) {
        byMint.set(WRAPPED_SOL_MINT, {
          mint: WRAPPED_SOL_MINT,
          symbol: "SOL",
          amount: solBalance,
          decimals: 9,
          usdValue: solBalance * solCgPrice,
          priceStatus: "available",
        });
      }
    }

    const tokens: TokenBalance[] = Array.from(byMint.values());

    const totalUsd = tokens
      .filter((t) => t.usdValue !== null)
      .reduce((sum, t) => sum + (t.usdValue ?? 0), 0);

    return {
      label,
      address,
      configured: true,
      rpcStatus: "ok",
      solBalance,
      tokens,
      totalUsd,
    };
  } catch (error) {
    return {
      label,
      address,
      configured: true,
      rpcStatus: "error",
      errorMessage: sanitizeRpcErrorMessage(error, "Failed to inspect Devnet account"),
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
  usdPricesByCoingeckoId?: Record<string, number>;
}): Promise<TreasurySnapshot> {
  const connection = params.connection ?? createDevnetConnection();

  const [multisigVault, restrictedAccount] = await Promise.all([
    inspectDevnetVault(
      connection,
      "Shared Squads Multisig Vault",
      params.multisigVaultAddress,
      params.knownTokens,
      params.stablecoinMint,
      params.usdPricesByCoingeckoId
    ),
    inspectDevnetVault(
      connection,
      "Restricted Small-Trade Execution Account",
      params.restrictedExecutorAddress,
      params.knownTokens,
      params.stablecoinMint,
      params.usdPricesByCoingeckoId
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
