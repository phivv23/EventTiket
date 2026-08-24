const { createHttpError } = require("../utils/httpError");
const { assertConfirmedReceipt, calculateReplacementFees, calculateBufferedGasLimit, assertOperationIdentity } = require("../domain/chainDelivery");
const { ChainTransactionRepository } = require("./chainTransactionRepository");

class BlockchainDeliveryService {
  constructor(options = {}) {
    this.repository = options.repository || new ChainTransactionRepository(options);
    this.provider = options.provider;
    this.signer = options.signer;
    this.guard = options.guard;
    this.requiredConfirmations = Number(options.requiredConfirmations || 1);
    this.replacementAfterMs = Number(options.replacementAfterMs || 60000);
    this.timeoutMs = Number(options.timeoutMs || 120000);
    this.maxFeeCap = BigInt(options.maxFeeCap || 100000000000n);
    this.priorityFeeCap = BigInt(options.priorityFeeCap || 5000000000n);
  }

  async confirmationCount(receipt) {
    const currentBlock = await this.provider.getBlockNumber();
    const canonicalHead = Math.max(Number(currentBlock), Number(receipt.blockNumber));
    return Math.max(0, canonicalHead - Number(receipt.blockNumber) + 1);
  }

  async waitForReceipt(tx) {
    let timer;
    try {
      return await Promise.race([
        tx.wait(this.requiredConfirmations),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(createHttpError(503, "Blockchain transaction confirmation timed out", "CHAIN_TX_TIMEOUT")), this.timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async verifyAndConfirm({ operation, receipt, txHash, context, parseReceipt, recoveredResult }) {
    const network = await this.provider.getNetwork();
    const confirmationCount = await this.confirmationCount(receipt);
    assertConfirmedReceipt({
      receipt,
      actualChainId: Number(network.chainId),
      expectedChainId: context.chainId,
      expectedContract: context.contractAddress,
      confirmationCount,
      requiredConfirmations: this.requiredConfirmations,
    });
    const parsedResult = recoveredResult || await parseReceipt(receipt);
    const result = { ...(parsedResult || {}), txHash: txHash || receipt.hash || receipt.transactionHash };
    await this.repository.markConfirmed(operation.id, {
      txHash: txHash || receipt.hash || receipt.transactionHash,
      receiptBlockNumber: Number(receipt.blockNumber),
      receiptBlockHash: receipt.blockHash,
      confirmationCount,
      gasUsed: receipt.gasUsed,
      result,
    });
    return result;
  }

  async executeOperation(input) {
    const context = await this.guard.assertReady(input.contractName);
    const networkNonce = await this.provider.getTransactionCount(context.relayerAddress, "pending");
    const operation = await this.repository.claimOperation({
      ...input,
      chainId: context.chainId,
      contractAddress: context.contractAddress,
      relayerAddress: context.relayerAddress,
      releaseId: context.releaseId,
      requiredConfirmations: this.requiredConfirmations,
      networkNonce,
    });
    assertOperationIdentity(operation, input);
    if (operation.status === "CONFIRMED") {
      return typeof operation.result_payload === "string"
        ? JSON.parse(operation.result_payload)
        : (operation.result_payload || {});
    }

    try {
      if (operation.status === "SUBMITTED" && operation.tx_hash) {
        const existingReceipt = await this.provider.getTransactionReceipt(operation.tx_hash);
        if (existingReceipt) {
          return await this.verifyAndConfirm({ operation, receipt: existingReceipt, txHash: operation.tx_hash, context, parseReceipt: input.parseReceipt });
        }
        const submittedAt = new Date(operation.submitted_at || 0).getTime();
        if (Date.now() - submittedAt < this.replacementAfterMs) {
          throw createHttpError(503, "Blockchain transaction is still pending", "CHAIN_TX_PENDING");
        }
      } else if (typeof input.recover === "function") {
        const recovered = await input.recover({ operationKey: input.operationKey, operation });
        if (recovered?.receipt) {
          return await this.verifyAndConfirm({
            operation,
            receipt: recovered.receipt,
            txHash: recovered.txHash,
            context,
            parseReceipt: input.parseReceipt,
            recoveredResult: recovered.result,
          });
        }
      }

      let gasLimit;
      if (typeof input.estimateGas === "function") {
        const estimatedGas = await input.estimateGas({ operationKey: input.operationKey });
        const latestBlock = await this.provider.getBlock("latest");
        gasLimit = calculateBufferedGasLimit({ estimatedGas, blockGasLimit: latestBlock.gasLimit });
      }
      const feeData = await this.provider.getFeeData();
      let fees = {
        maxFeePerGas: BigInt(feeData.maxFeePerGas || 0),
        maxPriorityFeePerGas: BigInt(feeData.maxPriorityFeePerGas || 0),
      };
      const replacing = operation.status === "SUBMITTED" && Boolean(operation.tx_hash);
      if (replacing) {
        fees = calculateReplacementFees({
          previousMaxFeePerGas: BigInt(operation.max_fee_per_gas || 0),
          previousMaxPriorityFeePerGas: BigInt(operation.max_priority_fee_per_gas || 0),
          suggestedMaxFeePerGas: fees.maxFeePerGas,
          suggestedMaxPriorityFeePerGas: fees.maxPriorityFeePerGas,
          maxFeeCap: this.maxFeeCap,
          priorityFeeCap: this.priorityFeeCap,
        });
      } else if (fees.maxFeePerGas > this.maxFeeCap || fees.maxPriorityFeePerGas > this.priorityFeeCap) {
        throw createHttpError(503, "Suggested transaction fee exceeds configured cap", "FEE_CAP_EXCEEDED");
      }

      const tx = await input.submit({
        nonce: Number(operation.nonce),
        fees,
        replacement: replacing,
        operationKey: input.operationKey,
        gasLimit,
      });
      if (replacing) {
        await this.repository.markReplaced(operation.id, {
          previousTxHash: operation.tx_hash,
          txHash: tx.hash,
          nonce: Number(operation.nonce),
          fees,
        });
      } else {
        await this.repository.markSubmitted(operation.id, {
          txHash: tx.hash,
          nonce: Number(operation.nonce),
          fees,
        });
      }
      let confirmedReceipt;
      let confirmedTxHash = tx.hash;
      try {
        confirmedReceipt = await this.waitForReceipt(tx);
      } catch (error) {
        if (error.code !== "TRANSACTION_REPLACED" || error.cancelled || !error.receipt || !error.replacement?.hash) throw error;
        confirmedReceipt = error.receipt;
        confirmedTxHash = error.replacement.hash;
        await this.repository.markReplaced(operation.id, {
          previousTxHash: tx.hash,
          txHash: confirmedTxHash,
          nonce: Number(operation.nonce),
          fees,
        });
      }
      return await this.verifyAndConfirm({ operation, receipt: confirmedReceipt, txHash: confirmedTxHash, context, parseReceipt: input.parseReceipt });
    } catch (error) {
      if (error.code === "CHAIN_TX_PENDING" || error.code === "CHAIN_TX_TIMEOUT") throw error;
      await this.repository.markFailed(operation.id, { code: error.code, error });
      if (new Set(["CHAIN_MISMATCH", "CONTRACT_MISMATCH", "RECEIPT_FAILED", "RECEIPT_BLOCK_MISSING"]).has(error.code)) {
        await this.guard.openCircuit(error.code, error);
      }
      throw error;
    }
  }
}

module.exports = { BlockchainDeliveryService };
