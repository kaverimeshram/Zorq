import { createHash } from "node:crypto";
import { Transaction, type Connection } from "@solana/web3.js";
import { appendAuditEvent } from "@/lib/db/audit";
import { getCommitteeOverview } from "@/lib/db/committee-repo";
import {
  claimTransactionForSubmission,
  createPreparedTransaction,
  DuplicateExecutionError,
  finalizeTransactionResult,
  getDailySpentUsd,
  getTransactionById,
  markTransactionBroadcast,
  replacePreparedTransactionPayload,
  updateTransactionSimulation,
} from "@/lib/db/governance-repo";
import {
  getCommitteeProposalBundle,
  updateProposalStatus,
} from "@/lib/db/intelligence-repo";
import { parseServerEnv } from "@/lib/config/env";
import {
  evaluateFreshness,
  getCoinGeckoClient,
  type CoinGeckoClient,
} from "@/lib/market/coingecko";
import { evaluateTreasuryPolicy } from "@/lib/policy/engine";
import { createDevnetConnection, fetchTreasurySnapshot, verifyDevnetGenesisHash } from "@/lib/solana/connection";
import {
  buildRestrictedSmallTradeTransaction,
  loadRestrictedExecutorKeypair,
  simulateDevnetTransaction,
  submitAndConfirmDevnetTransaction,
  type SimulationOutcome,
} from "@/lib/solana/executor";
import { fetchVerifiedExecutionQuote, type RouteQuoteVerification } from "@/lib/solana/quotes";
import {
  buildSquadsAnchorTransaction,
  buildSquadsSpendingLimitTransferTransaction,
  buildSquadsApproveAndExecuteTransaction,
  buildSquadsVaultTransferTransaction,
  inspectSquadsMultisig,
} from "@/lib/solana/squads";
import type {
  PolicyEvaluationResult,
  SquadsMultisigStatus,
  TransactionSummary,
} from "@/types/domain";

const DEFAULT_MAX_PRICE_DEVIATION_BPS = 200; // 2.00%

function assertPriceDeviationWithinBounds(params: {
  quotePriceUsd: number | null;
  referencePriceUsd: number | null;
  maxDeviationBps: number;
}): void {
  if (
    params.quotePriceUsd === null ||
    params.referencePriceUsd === null ||
    params.referencePriceUsd <= 0
  ) {
    return;
  }
  const deviationBps = Math.round(
    (Math.abs(params.quotePriceUsd - params.referencePriceUsd) / params.referencePriceUsd) *
      10_000
  );
  if (deviationBps > params.maxDeviationBps) {
    throw new ExecutionServiceError(
      422,
      "ERR_STALE_MARKET_DATA",
      `Quote price $${params.quotePriceUsd} deviates ${deviationBps} bps from CoinGecko spot reference $${params.referencePriceUsd} (max ${params.maxDeviationBps} bps).`
    );
  }
}

async function assertConnectionIsDevnetIfSupported(connection: Connection): Promise<void> {
  if (typeof (connection as { getGenesisHash?: unknown }).getGenesisHash === "function") {
    const isDevnet = await verifyDevnetGenesisHash(connection);
    if (!isDevnet) {
      throw new ExecutionServiceError(
        422,
        "ERR_POLICY_VIOLATION",
        "Connected Solana RPC cluster is NOT Solana Devnet; execution refused."
      );
    }
  }
}

const committeeMutexes = new Map<string, Promise<unknown>>();

async function withCommitteeLock<T>(committeeId: string, fn: () => Promise<T>): Promise<T> {
  const prev = committeeMutexes.get(committeeId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  committeeMutexes.set(committeeId, prev.then(() => current));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (committeeMutexes.get(committeeId) === current) {
      committeeMutexes.delete(committeeId);
    }
  }
}

function hashSerializedTxMessage(serializedTxBase64: string): string {
  const tx = Transaction.from(Buffer.from(serializedTxBase64, "base64"));
  return createHash("sha256").update(tx.serializeMessage()).digest("hex");
}

export class ExecutionServiceError extends Error {
  readonly status: number;
  readonly code:
    | "ERR_VALIDATION"
    | "ERR_NOT_FOUND"
    | "ERR_INVALID_STATE"
    | "ERR_POLICY_VIOLATION"
    | "ERR_STALE_MARKET_DATA"
    | "ERR_WORKFLOW_FAILED";
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ExecutionServiceError["code"],
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ExecutionServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface PrepareTransactionResult {
  transaction: TransactionSummary;
  serializedTxBase64: string;
  quote: RouteQuoteVerification;
  policyEvaluation: PolicyEvaluationResult;
  squadsStatus: SquadsMultisigStatus;
}

export async function prepareProposalTransaction(params: {
  proposalId: string;
  routeId?: string;
  network?: string;
  feePayer?: string;
  actor: string;
  connection?: Connection;
  coingecko?: CoinGeckoClient;
  dexFetchImpl?: typeof fetch;
  maxPriceDeviationBps?: number;
  nowMs?: number;
}): Promise<PrepareTransactionResult> {
  const network = params.network ?? "devnet";
  if (network !== "devnet") {
    throw new ExecutionServiceError(
      422,
      "ERR_POLICY_VIOLATION",
      `Unsupported network "${network}". Mainnet execution is prohibited; only Solana Devnet is supported.`
    );
  }

  const [overview, bundle] = await Promise.all([
    getCommitteeOverview(),
    getCommitteeProposalBundle(params.proposalId),
  ]);

  if (!bundle) {
    throw new ExecutionServiceError(404, "ERR_NOT_FOUND", `Proposal ${params.proposalId} not found.`);
  }

  if (!["approved", "approved_auto"].includes(bundle.proposal.status)) {
    throw new ExecutionServiceError(
      409,
      "ERR_INVALID_STATE",
      `Proposal must be in "approved" or "approved_auto" status before preparing a transaction (current: "${bundle.proposal.status}").`
    );
  }

  if (!bundle.treasurerProposal) {
    throw new ExecutionServiceError(
      409,
      "ERR_INVALID_STATE",
      "Treasurer preparation record is missing for this proposal."
    );
  }

  const policy = overview.activePolicy;
  const connection = params.connection ?? createDevnetConnection();
  await assertConnectionIsDevnetIfSupported(connection);
  const coingecko = params.coingecko ?? getCoinGeckoClient();
  const nowMs = params.nowMs ?? Date.now();

  const [snapshot, dailySpentUsd, squadsStatus] = await Promise.all([
    fetchTreasurySnapshot({
      multisigVaultAddress: overview.committee.treasuryAddress,
      restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
      stablecoinMint: overview.committee.baseStablecoinMint,
      knownTokens: policy.approvedTokens,
      connection,
      usdPricesByCoingeckoId: await (async () => {
        const prices: Record<string, number> = {};
        try {
          const ids = Array.from(
            new Set([
              "solana",
              ...(bundle.proposal.coingeckoId ? [bundle.proposal.coingeckoId] : []),
              ...policy.approvedTokens.map((t) => t.coingeckoId),
            ])
          );
          const spot = await coingecko.getSimplePrice(ids, false);
          if (spot.data) {
            for (const [k, v] of Object.entries(spot.data)) {
              if (typeof v?.usd === "number" && v.usd > 0) prices[k] = v.usd;
            }
          }
        } catch {
          // Leave prices empty if auxiliary CoinGecko call fails; quote step below still enforces fresh target price
        }
        return prices;
      })(),
    }),
    getDailySpentUsd(overview.committee.id),
    inspectSquadsMultisig({
      multisigAddress: overview.committee.multisigAddress,
      connection,
    }),
  ]);

  const requestedRoute = params.routeId ?? bundle.treasurerProposal.routeId;
  if (!policy.approvedRoutes.includes(requestedRoute)) {
    throw new ExecutionServiceError(
      422,
      "ERR_POLICY_VIOLATION",
      `Route "${requestedRoute}" is not permitted by active Policy v${policy.version}.`
    );
  }

  if (!bundle.proposal.coingeckoId) {
    throw new ExecutionServiceError(
      422,
      "ERR_STALE_MARKET_DATA",
      "Proposal has no CoinGecko asset identifier for quote verification."
    );
  }

  const amountUsd = bundle.treasurerProposal.proposedAllocationUsd;
  const matchedBalance =
    snapshot.multisigVault.tokens.find((t) => t.mint === bundle.proposal.tokenAddress) ??
    snapshot.restrictedExecutionAccount.tokens.find((t) => t.mint === bundle.proposal.tokenAddress);

  const quote = await fetchVerifiedExecutionQuote({
    coingeckoId: bundle.proposal.coingeckoId,
    inputStablecoinMint: overview.committee.baseStablecoinMint,
    outputTokenMint: bundle.proposal.tokenAddress,
    outputDecimals: matchedBalance?.decimals,
    amountUsd,
    policy,
    coingecko,
    preferredRouteId: requestedRoute,
    dexFetchImpl: params.dexFetchImpl,
    nowMs,
  });

  if (quote.quoteStatus !== "available" || quote.marketReferencePriceUsd === null) {
    throw new ExecutionServiceError(422, "ERR_STALE_MARKET_DATA", quote.note, { quote });
  }

  assertPriceDeviationWithinBounds({
    quotePriceUsd: quote.quotePriceUsd,
    referencePriceUsd: quote.marketReferencePriceUsd,
    maxDeviationBps: params.maxPriceDeviationBps ?? DEFAULT_MAX_PRICE_DEVIATION_BPS,
  });

  const existingTokenUsd =
    (snapshot.multisigVault.tokens.find((t) => t.mint === bundle.proposal.tokenAddress)?.usdValue ??
      0) +
    (snapshot.restrictedExecutionAccount.tokens.find(
      (t) => t.mint === bundle.proposal.tokenAddress
    )?.usdValue ?? 0);

  const policyEvaluation = evaluateTreasuryPolicy({
    amountUsd,
    network,
    tokenAddress: bundle.proposal.tokenAddress,
    coingeckoId: bundle.proposal.coingeckoId,
    routeId: quote.routeId,
    policy,
    treasurySnapshot: snapshot,
    dailySpentUsd,
    riskAssessment: bundle.riskAssessment,
    marketPriceUsd: quote.quotePriceUsd ?? quote.marketReferencePriceUsd,
    marketPriceObservedAt: quote.quoteFetchedAt,
    slippageBps: quote.expectedSlippageBps,
    existingTokenUsd,
    nowMs,
  });

  if (policyEvaluation.decision === "BLOCKED") {
    throw new ExecutionServiceError(
      422,
      "ERR_POLICY_VIOLATION",
      `Deterministic Policy v${policy.version} blocked transaction preparation: ${policyEvaluation.violations.join(
        ", "
      )}`,
      { evaluation: policyEvaluation }
    );
  }

  if (bundle.proposal.status === "approved_auto" && policyEvaluation.decision !== "ALLOWED") {
    throw new ExecutionServiceError(
      422,
      "ERR_POLICY_VIOLATION",
      `Proposal entered approved_auto earlier, but active Policy v${policy.version} now requires "${policyEvaluation.decision}". Re-deliberate to collect required human signers.`
    );
  }

  const executionMode: TransactionSummary["executionMode"] =
    policyEvaluation.decision === "ALLOWED" && bundle.proposal.status === "approved_auto"
      ? "restricted_auto"
      : "squads_multisig";

  if (executionMode === "squads_multisig") {
    const required = Math.max(
      bundle.approvalRequest?.requiredSigners ?? 1,
      policyEvaluation.requiredSigners,
      1
    );
    const activeSignerIds = new Set(
      overview.members
        .filter((m) => m.isActive && (m.role === "chair" || m.role === "signer"))
        .map((m) => m.id)
    );
    const approveCount = bundle.votes.filter(
      (v) => v.decision === "approve" && activeSignerIds.has(v.memberId)
    ).length;
    if (approveCount < required) {
      throw new ExecutionServiceError(
        409,
        "ERR_INVALID_STATE",
        `Active Policy v${policy.version} requires ${required} signer approval(s), but only ${approveCount} recorded.`
      );
    }
  }

  let serializedTxBase64: string;
  let squadsProposalPda: string | null = null;
  let squadsTransactionIndex: number | null = null;
  let squadsTxStatus: string | null = null;

  if (executionMode === "restricted_auto") {
    const executorKeypair = loadRestrictedExecutorKeypair();
    if (!executorKeypair) {
      throw new ExecutionServiceError(
        422,
        "ERR_INVALID_STATE",
        "DEVNET_SMALL_EXECUTOR_SECRET is not configured on the server; small autonomous execution is unavailable."
      );
    }
    const env = parseServerEnv();
    const mandateStablecoin = snapshot.multisigVault.tokens.find(
      (t) => t.mint === overview.committee.baseStablecoinMint
    );
    const mandateAmountRaw = quote.inputAmountRaw ? BigInt(quote.inputAmountRaw) : null;
    const mandateMultisig = squadsStatus.multisigAddress;
    if (
      env.squadsSpendingLimitAddress &&
      env.devnetEscrowRecipient &&
      mandateMultisig &&
      squadsStatus.existsOnDevnet &&
      mandateStablecoin &&
      mandateAmountRaw !== null &&
      mandateAmountRaw > 0n
    ) {
      if (
        executorKeypair.publicKey.toBase58() === overview.committee.treasuryAddress ||
        (overview.committee.restrictedExecutorAddress &&
          executorKeypair.publicKey.toBase58() !== overview.committee.restrictedExecutorAddress)
      ) {
        throw new ExecutionServiceError(
          422,
          "ERR_POLICY_VIOLATION",
          "Restricted executor keypair violates separation or configured committee address invariant."
        );
      }
      try {
        const built = await buildSquadsSpendingLimitTransferTransaction({
          connection,
          executorKeypair,
          multisigAddress: mandateMultisig,
          spendingLimitAddress: env.squadsSpendingLimitAddress,
          stablecoinMint: overview.committee.baseStablecoinMint,
          stablecoinDecimals: mandateStablecoin.decimals,
          recipientOwner: env.devnetEscrowRecipient,
          amountRaw: mandateAmountRaw,
          proposalId: bundle.proposal.id,
          quoteHash: quote.quoteHash,
        });
        serializedTxBase64 = built.serializedTxBase64;
        squadsTxStatus = "spending_limit_prepared";
      } catch (err) {
        throw new ExecutionServiceError(
          422,
          "ERR_POLICY_VIOLATION",
          `Agent mandate refused on chain rules: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    } else {
    const built = await buildRestrictedSmallTradeTransaction({
      connection,
      executorKeypair,
      mainTreasuryAddress: overview.committee.treasuryAddress,
      expectedExecutorAddress: overview.committee.restrictedExecutorAddress,
      escrowRecipient: env.devnetEscrowRecipient,
      proposalId: bundle.proposal.id,
      policyVersion: policy.version,
      amountUsd,
      quoteHash: quote.quoteHash,
      routeId: quote.routeId,
    });
    serializedTxBase64 = built.serializedTxBase64;
    }
  } else {
    const feePayer = params.feePayer ?? params.actor;
    const targetMultisig =
      squadsStatus.configured && squadsStatus.multisigAddress
        ? squadsStatus.multisigAddress
        : overview.committee.treasuryAddress;
    const nextIdx = (squadsStatus.transactionIndex ?? 0) + 1;
    const escrowRecipient = parseServerEnv().devnetEscrowRecipient;
    const vaultStablecoin = snapshot.multisigVault.tokens.find(
      (t) => t.mint === overview.committee.baseStablecoinMint
    );
    const inputAmountRaw = quote.inputAmountRaw ? BigInt(quote.inputAmountRaw) : null;
    const canExecuteVaultTransfer =
      squadsStatus.existsOnDevnet &&
      Boolean(escrowRecipient) &&
      vaultStablecoin !== undefined &&
      inputAmountRaw !== null &&
      inputAmountRaw > 0n &&
      vaultStablecoin.amount >= amountUsd;
    const threshold = squadsStatus.threshold ?? 1;
    const chairLimitAddress = parseServerEnv().squadsChairSpendingLimitAddress;
    const awaitingSecond = bundle.transactions.find(
      (t) => t.status === "pending_signatures" && t.squadsTxStatus === "awaiting_second_approval"
    );

    if (awaitingSecond) {
      if (awaitingSecond.squadsTransactionIndex == null) {
        throw new ExecutionServiceError(409, "ERR_INVALID_STATE", "Open Squads proposal has no transaction index.");
      }
      const built = await buildSquadsApproveAndExecuteTransaction({
        connection,
        member: feePayer,
        multisigAddress: targetMultisig,
        transactionIndex: awaitingSecond.squadsTransactionIndex,
        proposalId: bundle.proposal.id,
        quoteHash: awaitingSecond.quoteHash ?? quote.quoteHash,
      });
      const updated = await replacePreparedTransactionPayload({
        transactionId: awaitingSecond.id,
        preparedTxBase64: built.serializedTxBase64,
        preparedMessageSha256: hashSerializedTxMessage(built.serializedTxBase64),
        squadsTxStatus: "vault_execute_prepared",
      });
      return {
        transaction: updated,
        serializedTxBase64: built.serializedTxBase64,
        quote,
        policyEvaluation,
        squadsStatus,
      };
    }

    if (
      canExecuteVaultTransfer &&
      threshold >= 2 &&
      policyEvaluation.requiredSigners <= 1 &&
      chairLimitAddress
    ) {
      // Chair mandate: one human may move up to the Chair's on-chain daily cap alone.
      const built = await buildSquadsSpendingLimitTransferTransaction({
        connection,
        member: feePayer,
        memoMode: "chair_mandate",
        multisigAddress: targetMultisig,
        spendingLimitAddress: chairLimitAddress,
        stablecoinMint: overview.committee.baseStablecoinMint,
        stablecoinDecimals: vaultStablecoin.decimals,
        recipientOwner: escrowRecipient!,
        amountRaw: inputAmountRaw,
        proposalId: bundle.proposal.id,
        quoteHash: quote.quoteHash,
      });
      serializedTxBase64 = built.serializedTxBase64;
      squadsTxStatus = "chair_limit_prepared";
    } else if (canExecuteVaultTransfer) {
      const built = await buildSquadsVaultTransferTransaction({
        connection,
        member: feePayer,
        multisigAddress: targetMultisig,
        nextTransactionIndex: nextIdx,
        stablecoinMint: overview.committee.baseStablecoinMint,
        stablecoinDecimals: vaultStablecoin.decimals,
        recipientOwner: escrowRecipient!,
        amountRaw: inputAmountRaw,
        proposalId: bundle.proposal.id,
        quoteHash: quote.quoteHash,
        phase: threshold >= 2 ? "propose" : "atomic",
      });
      serializedTxBase64 = built.serializedTxBase64;
      squadsProposalPda = built.squadsProposalPda;
      squadsTransactionIndex = built.squadsTransactionIndex;
      squadsTxStatus = threshold >= 2 ? "vault_proposal_prepared" : "vault_transfer_prepared";
    } else {
      const built = await buildSquadsAnchorTransaction({
        connection,
        feePayer,
        multisigAddress: targetMultisig,
        nextTransactionIndex: nextIdx,
        proposalId: bundle.proposal.id,
        quoteHash: quote.quoteHash,
        policyVersion: policy.version,
        amountUsd,
        routeId: quote.routeId,
      });
      serializedTxBase64 = built.serializedTxBase64;
      squadsProposalPda = built.squadsProposalPda;
      squadsTransactionIndex = built.squadsTransactionIndex;
      squadsTxStatus = squadsStatus.existsOnDevnet
        ? "anchor_prepared_for_multisig"
        : "squads_unconfigured_anchor_prepared";
    }
  }

  const preparedMessageSha256 = hashSerializedTxMessage(serializedTxBase64);
  const idempotencyKey = `${bundle.proposal.id}:${quote.quoteHash.slice(0, 16)}`;

  let transaction: TransactionSummary;
  try {
    transaction = await withCommitteeLock(overview.committee.id, () =>
      createPreparedTransaction({
        proposalId: bundle.proposal.id,
        committeeId: overview.committee.id,
        executionMode,
        routeId: quote.routeId,
        squadsTransactionIndex,
        squadsProposalPda,
        squadsTxStatus,
        inputMint: quote.inputMint,
        outputMint: quote.outputMint,
        amountUsd,
        inputAmountRaw: quote.inputAmountRaw,
        expectedOutputRaw: quote.expectedOutputRaw,
        quotePriceUsd: quote.quotePriceUsd ?? quote.marketReferencePriceUsd!,
        marketRefPriceUsd: quote.marketReferencePriceUsd!,
        expectedSlippageBps: quote.expectedSlippageBps ?? 0,
        quoteFetchedAt: quote.quoteFetchedAt,
        idempotencyKey,
        quoteHash: quote.quoteHash,
        preparedTxBase64: serializedTxBase64,
        preparedMessageSha256,
        actor: params.actor,
      })
    );
  } catch (err) {
    if (err instanceof DuplicateExecutionError) {
      throw new ExecutionServiceError(409, "ERR_INVALID_STATE", err.message);
    }
    throw err;
  }

  return {
    transaction,
    serializedTxBase64,
    quote,
    policyEvaluation,
    squadsStatus,
  };
}

export async function simulateProposalTransaction(params: {
  proposalId: string;
  transactionId: string;
  serializedTxBase64?: string;
  actor: string;
  connection?: Connection;
}): Promise<{ simulation: SimulationOutcome; transaction: TransactionSummary }> {
  const [overview, tx] = await Promise.all([
    getCommitteeOverview(),
    getTransactionById(params.transactionId),
  ]);

  if (!tx || tx.proposalId !== params.proposalId) {
    throw new ExecutionServiceError(
      404,
      "ERR_NOT_FOUND",
      `Transaction ${params.transactionId} not found for proposal ${params.proposalId}.`
    );
  }

  if (["submitted", "confirmed", "failed"].includes(tx.status)) {
    throw new ExecutionServiceError(
      409,
      "ERR_INVALID_STATE",
      `Transaction ${tx.id} in terminal/submitted status "${tx.status}" cannot be re-simulated.`
    );
  }

  const connection = params.connection ?? createDevnetConnection();
  let serialized = tx.preparedTxBase64 ?? params.serializedTxBase64;

  if (params.serializedTxBase64 && tx.preparedMessageSha256) {
    let incomingHash: string;
    try {
      incomingHash = hashSerializedTxMessage(params.serializedTxBase64);
    } catch {
      throw new ExecutionServiceError(
        400,
        "ERR_VALIDATION",
        "Malformed serializedTxBase64 supplied for simulation."
      );
    }
    if (incomingHash !== tx.preparedMessageSha256) {
      throw new ExecutionServiceError(
        400,
        "ERR_VALIDATION",
        "Simulation payload does not match the prepared transaction message."
      );
    }
    serialized = params.serializedTxBase64;
  }

  if (!serialized) {
    throw new ExecutionServiceError(
      409,
      "ERR_INVALID_STATE",
      "Prepared transaction payload is unavailable; re-prepare the Devnet transaction."
    );
  }

  const simulation = await simulateDevnetTransaction({
    connection,
    serializedTxBase64: serialized,
  });

  const updated = await updateTransactionSimulation({
    transactionId: tx.id,
    committeeId: overview.committee.id,
    proposalId: tx.proposalId,
    passed: simulation.passed,
    logs: simulation.logs,
    unitsConsumed: simulation.unitsConsumed,
    errorMessage: simulation.errorMessage,
    actor: params.actor,
  });

  if (!simulation.passed) {
    throw new ExecutionServiceError(
      422,
      "ERR_WORKFLOW_FAILED",
      simulation.errorMessage ?? "Solana Devnet simulation failed.",
      { simulation, transaction: updated }
    );
  }

  return { simulation, transaction: updated };
}

export async function executeProposalTransaction(params: {
  proposalId: string;
  transactionId: string;
  signedTxBase64?: string;
  network?: string;
  actor: string;
  connection?: Connection;
  coingecko?: CoinGeckoClient;
  maxPriceDeviationBps?: number;
  nowMs?: number;
}): Promise<{ transaction: TransactionSummary; signature: string; explorerUrl: string }> {
  const network = params.network ?? "devnet";
  if (network !== "devnet") {
    throw new ExecutionServiceError(
      422,
      "ERR_POLICY_VIOLATION",
      `Unsupported network "${network}". Only Solana Devnet execution is allowed.`
    );
  }

  const [overview, bundle, tx] = await Promise.all([
    getCommitteeOverview(),
    getCommitteeProposalBundle(params.proposalId),
    getTransactionById(params.transactionId),
  ]);

  if (!bundle) {
    throw new ExecutionServiceError(404, "ERR_NOT_FOUND", `Proposal ${params.proposalId} not found.`);
  }
  if (!tx || tx.proposalId !== params.proposalId) {
    throw new ExecutionServiceError(
      404,
      "ERR_NOT_FOUND",
      `Transaction ${params.transactionId} not found for proposal ${params.proposalId}.`
    );
  }

  if (["submitted", "confirmed", "failed"].includes(tx.status)) {
    throw new ExecutionServiceError(
      409,
      "ERR_INVALID_STATE",
      `Transaction ${tx.id} in terminal/submitted status "${tx.status}" cannot be executed.`
    );
  }

  if (!["approved", "approved_auto"].includes(bundle.proposal.status)) {
    throw new ExecutionServiceError(
      409,
      "ERR_INVALID_STATE",
      `Proposal must be "approved" or "approved_auto" before execution (current: "${bundle.proposal.status}").`
    );
  }

  if (tx.simulationStatus !== "passed") {
    throw new ExecutionServiceError(
      422,
      "ERR_INVALID_STATE",
      `Transaction must pass Devnet simulation before execution (simulationStatus="${tx.simulationStatus}").`
    );
  }

  const nowMs = params.nowMs ?? Date.now();
  const policy = overview.activePolicy;
  const quoteFreshness = tx.quoteFetchedAt
    ? evaluateFreshness(tx.quoteFetchedAt, policy.maxPriceAgeSeconds, nowMs)
    : "unavailable";
  if (quoteFreshness !== "available") {
    throw new ExecutionServiceError(
      422,
      "ERR_STALE_MARKET_DATA",
      `Prepared quote is ${quoteFreshness} (maxPriceAgeSeconds=${policy.maxPriceAgeSeconds}); re-prepare transaction.`
    );
  }

  const connection = params.connection ?? createDevnetConnection();
  await assertConnectionIsDevnetIfSupported(connection);

  // Price drift guard between prepared quote and live CoinGecko reference price
  const execPrices: Record<string, number> = {};
  let liveReferencePrice = tx.marketRefPriceUsd ?? null;
  if (bundle.proposal.coingeckoId && params.coingecko) {
    const freshSpot = await params.coingecko.getSimplePrice([bundle.proposal.coingeckoId], true);
    const liveUsd = freshSpot.data?.[bundle.proposal.coingeckoId]?.usd;
    if (typeof liveUsd === "number" && liveUsd > 0) {
      liveReferencePrice = liveUsd;
    }
  }
  if (bundle.proposal.coingeckoId && liveReferencePrice) {
    execPrices[bundle.proposal.coingeckoId] = liveReferencePrice;
  }
  assertPriceDeviationWithinBounds({
    quotePriceUsd: tx.quotePriceUsd ?? null,
    referencePriceUsd: liveReferencePrice,
    maxDeviationBps: params.maxPriceDeviationBps ?? DEFAULT_MAX_PRICE_DEVIATION_BPS,
  });
  const [snapshot, dailySpentUsd] = await Promise.all([
    fetchTreasurySnapshot({
      multisigVaultAddress: overview.committee.treasuryAddress,
      restrictedExecutorAddress: overview.committee.restrictedExecutorAddress,
      stablecoinMint: overview.committee.baseStablecoinMint,
      knownTokens: policy.approvedTokens,
      connection,
      usdPricesByCoingeckoId: execPrices,
    }),
    getDailySpentUsd(overview.committee.id, tx.id),
  ]);

  const existingTokenUsd =
    (snapshot.multisigVault.tokens.find((t) => t.mint === bundle.proposal.tokenAddress)?.usdValue ??
      0) +
    (snapshot.restrictedExecutionAccount.tokens.find(
      (t) => t.mint === bundle.proposal.tokenAddress
    )?.usdValue ?? 0);

  const policyEval = evaluateTreasuryPolicy({
    amountUsd: tx.amountUsd,
    network,
    tokenAddress: bundle.proposal.tokenAddress,
    coingeckoId: bundle.proposal.coingeckoId,
    routeId: tx.routeId,
    policy,
    treasurySnapshot: snapshot,
    dailySpentUsd,
    riskAssessment: bundle.riskAssessment,
    marketPriceUsd: tx.marketRefPriceUsd ?? null,
    marketPriceObservedAt: tx.quoteFetchedAt ?? null,
    slippageBps: tx.expectedSlippageBps,
    existingTokenUsd,
    nowMs,
  });

  if (policyEval.decision === "BLOCKED") {
    throw new ExecutionServiceError(
      422,
      "ERR_POLICY_VIOLATION",
      `Active Policy v${policy.version} blocks execution: ${policyEval.violations.join(", ")}`,
      { evaluation: policyEval }
    );
  }

  if (bundle.proposal.status === "approved_auto" && policyEval.decision !== "ALLOWED") {
    throw new ExecutionServiceError(
      422,
      "ERR_POLICY_VIOLATION",
      `Proposal was auto-approved under an earlier policy, but active Policy v${policy.version} requires "${policyEval.decision}".`
    );
  }

  if (tx.executionMode === "restricted_auto") {
    if (policyEval.decision !== "ALLOWED" || tx.amountUsd > policy.smallAutoLimitUsd) {
      throw new ExecutionServiceError(
        422,
        "ERR_POLICY_VIOLATION",
        `Restricted small-auto execution refused: amount $${tx.amountUsd} or policy decision "${policyEval.decision}" exceeds autonomous bounds.`
      );
    }
  } else {
    const required = Math.max(
      bundle.approvalRequest?.requiredSigners ?? 1,
      policyEval.requiredSigners,
      1
    );
    const activeSignerIds = new Set(
      overview.members
        .filter((m) => m.isActive && (m.role === "chair" || m.role === "signer"))
        .map((m) => m.id)
    );
    const approveCount = bundle.votes.filter(
      (v) => v.decision === "approve" && activeSignerIds.has(v.memberId)
    ).length;
    if (approveCount < required) {
      throw new ExecutionServiceError(
        409,
        "ERR_INVALID_STATE",
        `Multisig approval quorum incomplete (${approveCount}/${required}).`
      );
    }
    if (!params.signedTxBase64) {
      throw new ExecutionServiceError(
        400,
        "ERR_VALIDATION",
        "Signed Squads/governance transaction (signedTxBase64) is required for multisig execution."
      );
    }
  }

  let rawSignedTx: Buffer;
  if (tx.executionMode === "restricted_auto") {
    if (!tx.preparedTxBase64) {
      throw new ExecutionServiceError(
        409,
        "ERR_INVALID_STATE",
        "Prepared restricted_auto transaction payload is missing."
      );
    }
    const executorKeypair = loadRestrictedExecutorKeypair();
    if (!executorKeypair) {
      throw new ExecutionServiceError(
        422,
        "ERR_INVALID_STATE",
        "DEVNET_SMALL_EXECUTOR_SECRET is not configured."
      );
    }
    if (
      executorKeypair.publicKey.toBase58() === overview.committee.treasuryAddress ||
      (overview.committee.restrictedExecutorAddress &&
        executorKeypair.publicKey.toBase58() !== overview.committee.restrictedExecutorAddress)
    ) {
      throw new ExecutionServiceError(
        422,
        "ERR_POLICY_VIOLATION",
        "Restricted executor keypair violates separation or configured committee address invariant."
      );
    }
    rawSignedTx = Buffer.from(tx.preparedTxBase64, "base64");
  } else {
    try {
      rawSignedTx = Buffer.from(params.signedTxBase64!, "base64");
      const decodedTx = Transaction.from(rawSignedTx);
      const signedMsgHash = createHash("sha256")
        .update(decodedTx.serializeMessage())
        .digest("hex");
      if (!tx.preparedMessageSha256 || signedMsgHash !== tx.preparedMessageSha256) {
        throw new Error(
          "Signed transaction message does not match the prepared and simulated transaction bytes."
        );
      }
      if (!decodedTx.verifySignatures()) {
        throw new Error("Signed transaction failed Ed25519 signature verification.");
      }
    } catch (err) {
      throw new ExecutionServiceError(
        400,
        "ERR_VALIDATION",
        err instanceof Error ? err.message : "Invalid signed transaction payload."
      );
    }
  }

  const claimed = await withCommitteeLock(overview.committee.id, async () => {
    const freshDailySpent = await getDailySpentUsd(overview.committee.id, tx.id);
    const lockPolicy = evaluateTreasuryPolicy({
      amountUsd: tx.amountUsd,
      network,
      tokenAddress: bundle.proposal.tokenAddress,
      coingeckoId: bundle.proposal.coingeckoId,
      routeId: tx.routeId,
      policy,
      treasurySnapshot: snapshot,
      dailySpentUsd: freshDailySpent,
      riskAssessment: bundle.riskAssessment,
      marketPriceUsd: tx.marketRefPriceUsd ?? null,
      marketPriceObservedAt: tx.quoteFetchedAt ?? null,
      slippageBps: tx.expectedSlippageBps,
      existingTokenUsd,
      nowMs,
    });
    if (lockPolicy.decision === "BLOCKED") {
      throw new ExecutionServiceError(
        422,
        "ERR_POLICY_VIOLATION",
        `Concurrent daily/reserve policy gate blocked execution: ${lockPolicy.violations.join(", ")}`
      );
    }

    try {
      return await claimTransactionForSubmission(tx.id);
    } catch (err) {
      if (err instanceof DuplicateExecutionError) {
        throw new ExecutionServiceError(409, "ERR_INVALID_STATE", err.message);
      }
      throw err;
    }
  });

  await appendAuditEvent({
    committeeId: overview.committee.id,
    proposalId: bundle.proposal.id,
    eventType: "TX_SUBMITTED",
    actor: params.actor,
    eventData: {
      transactionId: claimed.id,
      executionMode: claimed.executionMode,
      routeId: claimed.routeId,
      amountUsd: claimed.amountUsd,
    },
  });

  let broadcastSig: string | null = null;
  let broadcastExplorer: string | null = null;

  try {
    const confirmed = await submitAndConfirmDevnetTransaction({
      connection,
      rawSignedTx,
      onBroadcast: async (signature, explorerUrl) => {
        broadcastSig = signature;
        broadcastExplorer = explorerUrl;
        await markTransactionBroadcast(claimed.id, signature, explorerUrl);
      },
    });

    if (claimed.squadsTxStatus === "vault_proposal_prepared") {
      // 2-of-2: the first member's create+propose+approve landed; the vault has not moved yet.
      const reopened = await replacePreparedTransactionPayload({
        transactionId: claimed.id,
        preparedTxBase64: null,
        preparedMessageSha256: null,
        squadsTxStatus: "awaiting_second_approval",
      });
      await appendAuditEvent({
        committeeId: overview.committee.id,
        proposalId: bundle.proposal.id,
        eventType: "TX_CONFIRMED",
        actor: params.actor,
        eventData: {
          transactionId: claimed.id,
          step: "squads_proposal_approved_awaiting_second_signer",
          signature: confirmed.signature,
          squadsTransactionIndex: claimed.squadsTransactionIndex,
        },
      });
      return { transaction: reopened, signature: confirmed.signature, explorerUrl: confirmed.explorerUrl };
    }

    const finalized = await finalizeTransactionResult({
      transactionId: claimed.id,
      committeeId: overview.committee.id,
      proposalId: bundle.proposal.id,
      status: "confirmed",
      signature: confirmed.signature,
      explorerUrl: confirmed.explorerUrl,
      errorMessage: null,
      squadsTxStatus:
        claimed.executionMode === "squads_multisig"
          ? claimed.squadsTxStatus === "vault_transfer_prepared" ||
            claimed.squadsTxStatus === "vault_execute_prepared"
            ? "vault_transaction_executed"
            : claimed.squadsTxStatus === "chair_limit_prepared"
              ? "chair_spending_limit_executed"
              : "memo_anchor_confirmed"
          : null,
      actor: params.actor,
    });

    await updateProposalStatus({
      proposalId: bundle.proposal.id,
      toStatus: "executed",
      changedBy: params.actor,
      reason: `Devnet transaction confirmed (${confirmed.signature}).`,
    });

    return {
      transaction: finalized,
      signature: confirmed.signature,
      explorerUrl: confirmed.explorerUrl,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Devnet transaction submission failed";
    await finalizeTransactionResult({
      transactionId: claimed.id,
      committeeId: overview.committee.id,
      proposalId: bundle.proposal.id,
      status: "failed",
      signature: broadcastSig,
      explorerUrl: broadcastExplorer,
      errorMessage: message,
      actor: params.actor,
    });

    throw new ExecutionServiceError(502, "ERR_WORKFLOW_FAILED", message);
  }
}
