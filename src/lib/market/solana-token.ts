import { PublicKey, type Connection } from "@solana/web3.js";
import { createDevnetConnection } from "@/lib/solana/connection";
import type { DataStatus } from "@/types/domain";

export interface SolanaTokenInspection {
  mintAddress: string;
  mintExistsOnDevnet: boolean;
  decimals: number | null;
  totalSupplyUi: number | null;
  top5HolderConcentrationPct: number | null;
  largestAccountsCount: number | null;
  dataStatus: DataStatus;
  source: "solana_devnet_rpc";
  endpointRef: string;
  observedAt: string;
  unavailableReason: string | null;
}

export async function inspectSolanaTokenOnDevnet(params: {
  mintAddress: string;
  connection?: Connection;
}): Promise<SolanaTokenInspection> {
  const observedAt = new Date().toISOString();
  let pubkey: PublicKey;
  try {
    pubkey = new PublicKey(params.mintAddress);
  } catch {
    return {
      mintAddress: params.mintAddress,
      mintExistsOnDevnet: false,
      decimals: null,
      totalSupplyUi: null,
      top5HolderConcentrationPct: null,
      largestAccountsCount: null,
      dataStatus: "unavailable",
      source: "solana_devnet_rpc",
      endpointRef: "getParsedAccountInfo + getTokenLargestAccounts",
      observedAt,
      unavailableReason: "Mint address is not a valid Solana base58 public key.",
    };
  }

  const connection = params.connection ?? createDevnetConnection();
  try {
    const accountInfo = await connection.getParsedAccountInfo(pubkey, "confirmed");
    if (!accountInfo.value) {
      return {
        mintAddress: params.mintAddress,
        mintExistsOnDevnet: false,
        decimals: null,
        totalSupplyUi: null,
        top5HolderConcentrationPct: null,
        largestAccountsCount: null,
        dataStatus: "unavailable",
        source: "solana_devnet_rpc",
        endpointRef: "getParsedAccountInfo",
        observedAt,
        unavailableReason:
          "Mint account does not exist on Solana Devnet (CoinGecko listing may only exist on Mainnet).",
      };
    }

    const parsedData = accountInfo.value.data as {
      parsed?: {
        type?: string;
        info?: {
          decimals?: number;
          supply?: string;
        };
      };
    };

    if (parsedData.parsed?.type !== "mint") {
      return {
        mintAddress: params.mintAddress,
        mintExistsOnDevnet: false,
        decimals: null,
        totalSupplyUi: null,
        top5HolderConcentrationPct: null,
        largestAccountsCount: null,
        dataStatus: "unavailable",
        source: "solana_devnet_rpc",
        endpointRef: "getParsedAccountInfo",
        observedAt,
        unavailableReason: "Devnet account is not an SPL Token mint.",
      };
    }

    const decimals = parsedData.parsed?.info?.decimals ?? null;
    const rawSupplyStr = parsedData.parsed?.info?.supply ?? null;
    const totalSupplyUi =
      decimals !== null && rawSupplyStr !== null
        ? Number(rawSupplyStr) / 10 ** decimals
        : null;

    if (totalSupplyUi === null || totalSupplyUi <= 0) {
      return {
        mintAddress: params.mintAddress,
        mintExistsOnDevnet: true,
        decimals,
        totalSupplyUi,
        top5HolderConcentrationPct: null,
        largestAccountsCount: null,
        dataStatus: "unavailable",
        source: "solana_devnet_rpc",
        endpointRef: "getParsedAccountInfo + getTokenLargestAccounts",
        observedAt,
        unavailableReason: "Devnet mint has zero or unparseable supply; holder concentration unavailable.",
      };
    }

    const largest = await connection.getTokenLargestAccounts(pubkey, "confirmed");
    const top5SumUi = largest.value.slice(0, 5).reduce((acc, item) => {
      const ui =
        item.uiAmount ??
        (item.uiAmountString !== undefined
          ? Number(item.uiAmountString)
          : item.amount && decimals !== null
            ? Number(item.amount) / 10 ** decimals
            : 0);
      return acc + (Number.isFinite(ui) ? ui : 0);
    }, 0);

    const top5Pct = Math.min(100, Number(((top5SumUi / totalSupplyUi) * 100).toFixed(2)));

    return {
      mintAddress: params.mintAddress,
      mintExistsOnDevnet: true,
      decimals,
      totalSupplyUi,
      top5HolderConcentrationPct: top5Pct,
      largestAccountsCount: largest.value.length,
      dataStatus: "available",
      source: "solana_devnet_rpc",
      endpointRef: "getParsedAccountInfo + getTokenLargestAccounts",
      observedAt,
      unavailableReason: null,
    };
  } catch (err) {
    return {
      mintAddress: params.mintAddress,
      mintExistsOnDevnet: false,
      decimals: null,
      totalSupplyUi: null,
      top5HolderConcentrationPct: null,
      largestAccountsCount: null,
      dataStatus: "unavailable",
      source: "solana_devnet_rpc",
      endpointRef: "getParsedAccountInfo + getTokenLargestAccounts",
      observedAt,
      unavailableReason: err instanceof Error ? err.message : "Solana Devnet RPC inspection failed.",
    };
  }
}
