const { ethers } = require("ethers");
const { createHttpError } = require("../utils/httpError");

function buildOperationKey(eventKey) {
  if (!eventKey || typeof eventKey !== "string") throw new Error("Blockchain event key is required");
  return ethers.keccak256(ethers.toUtf8Bytes(eventKey));
}

function sameAddress(left, right) {
  try {
    return ethers.getAddress(left) === ethers.getAddress(right);
  } catch (_) {
    return false;
  }
}

function assertConfirmedReceipt({
  receipt,
  actualChainId,
  expectedChainId,
  expectedContract,
  confirmationCount,
  requiredConfirmations,
}) {
  if (Number(actualChainId) !== Number(expectedChainId)) {
    throw createHttpError(503, "Blockchain receipt chain mismatch", "CHAIN_MISMATCH");
  }
  if (!receipt || Number(receipt.status) !== 1) {
    throw createHttpError(502, "Blockchain receipt status is not successful", "RECEIPT_FAILED");
  }
  if (!sameAddress(receipt.to, expectedContract)) {
    throw createHttpError(502, "Blockchain receipt contract mismatch", "CONTRACT_MISMATCH");
  }
  if (!receipt.blockHash || !Number.isInteger(Number(receipt.blockNumber))) {
    throw createHttpError(502, "Blockchain receipt block is missing", "RECEIPT_BLOCK_MISSING");
  }
  if (Number(confirmationCount) < Number(requiredConfirmations)) {
    throw createHttpError(503, "Blockchain receipt has insufficient confirmations", "INSUFFICIENT_CONFIRMATIONS");
  }
  return true;
}

function bumpByTwelvePointFivePercent(value) {
  const amount = BigInt(value);
  return (amount * 1125n + 999n) / 1000n;
}

function calculateReplacementFees({
  previousMaxFeePerGas,
  previousMaxPriorityFeePerGas,
  suggestedMaxFeePerGas,
  suggestedMaxPriorityFeePerGas,
  maxFeeCap,
  priorityFeeCap,
}) {
  const maxFeePerGas = [
    bumpByTwelvePointFivePercent(previousMaxFeePerGas),
    BigInt(suggestedMaxFeePerGas || 0),
  ].reduce((max, value) => value > max ? value : max, 0n);
  const maxPriorityFeePerGas = [
    bumpByTwelvePointFivePercent(previousMaxPriorityFeePerGas),
    BigInt(suggestedMaxPriorityFeePerGas || 0),
  ].reduce((max, value) => value > max ? value : max, 0n);
  if (maxFeePerGas > BigInt(maxFeeCap) || maxPriorityFeePerGas > BigInt(priorityFeeCap)) {
    throw createHttpError(503, "Replacement fee exceeds configured cap", "FEE_CAP_EXCEEDED");
  }
  return { maxFeePerGas, maxPriorityFeePerGas };
}

function calculateBufferedGasLimit({ estimatedGas, blockGasLimit, bufferBps = 12000n, blockCapBps = 9500n }) {
  const estimate = BigInt(estimatedGas);
  const blockLimit = BigInt(blockGasLimit);
  if (estimate <= 0n || blockLimit <= 0n) throw createHttpError(503, "Blockchain gas estimate is invalid", "GAS_ESTIMATE_INVALID");
  const buffered = (estimate * BigInt(bufferBps) + 9999n) / 10000n;
  const maximum = (blockLimit * BigInt(blockCapBps)) / 10000n;
  if (buffered > maximum) throw createHttpError(503, "Estimated transaction gas exceeds the block safety cap", "GAS_LIMIT_EXCEEDED");
  return buffered;
}

function assertOperationIdentity(operation, input) {
  const comparisons = [
    [operation.event_key, input.eventKey],
    [operation.action_type, input.actionType],
    [operation.entity_type, input.entityType],
    [String(operation.entity_id), String(input.entityId)],
    [String(operation.calldata_hash).toLowerCase(), String(input.calldataHash).toLowerCase()],
  ];
  if (comparisons.some(([actual, expected]) => actual !== expected)) {
    throw createHttpError(409, "Blockchain event key was reused with different operation data", "CHAIN_EVENT_KEY_CONFLICT");
  }
}

module.exports = { buildOperationKey, assertConfirmedReceipt, calculateReplacementFees, calculateBufferedGasLimit, sameAddress, assertOperationIdentity };
