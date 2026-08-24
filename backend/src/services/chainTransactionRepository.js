const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");

class ChainTransactionRepository {
  constructor(options = {}) {
    this.pool = options.pool || pool;
  }

  async claimOperation({
    eventKey, outboxEventId, actionType, entityType, entityId, chainId,
    contractAddress, relayerAddress, calldataHash, releaseId,
    requiredConfirmations, networkNonce,
  }) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const id = uuidv4();
      const normalizedAddress = relayerAddress.toLowerCase();
      await connection.query(
        `INSERT INTO blockchain_transactions
         (id, event_key, outbox_event_id, action_type, entity_type, entity_id, chain_id,
          status, contract_address, relayer_address, nonce, calldata_hash, release_id,
          required_confirmations)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, NULL, ?, ?, ?)`,
        [
          id, eventKey, outboxEventId || null, actionType, entityType, entityId, chainId,
          contractAddress, normalizedAddress, calldataHash, releaseId, requiredConfirmations,
        ]
      );

      const [nonceRows] = await connection.query(
        "SELECT next_nonce FROM relayer_nonces WHERE chain_id = ? AND relayer_address = ? FOR UPDATE",
        [chainId, normalizedAddress]
      );
      const nonce = nonceRows.length
        ? Math.max(Number(nonceRows[0].next_nonce), Number(networkNonce))
        : Number(networkNonce);
      await connection.query(
        `INSERT INTO relayer_nonces (chain_id, relayer_address, next_nonce)
         VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE next_nonce = VALUES(next_nonce), version = version + 1`,
        [chainId, normalizedAddress, nonce + 1]
      );

      await connection.query(
        "UPDATE blockchain_transactions SET nonce = ? WHERE id = ?",
        [nonce, id]
      );
      await connection.commit();
      return {
        id,
        event_key: eventKey,
        action_type: actionType,
        entity_type: entityType,
        entity_id: entityId,
        calldata_hash: calldataHash,
        status: "PENDING",
        nonce,
        chain_id: chainId,
        contract_address: contractAddress,
        relayer_address: normalizedAddress,
        required_confirmations: requiredConfirmations,
      };
    } catch (error) {
      await connection.rollback();
      if (error.code === "ER_DUP_ENTRY") {
        const [rows] = await this.pool.query("SELECT * FROM blockchain_transactions WHERE event_key = ?", [eventKey]);
        if (rows.length) return rows[0];
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async markSubmitted(operationId, { txHash, nonce, fees }) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [attemptRows] = await connection.query(
        "SELECT COALESCE(MAX(attempt_no), 0) + 1 AS next_attempt FROM blockchain_transaction_attempts WHERE blockchain_transaction_id = ? FOR UPDATE",
        [operationId]
      );
      const attemptNo = Number(attemptRows[0]?.next_attempt || 1);
      await connection.query(
        `INSERT INTO blockchain_transaction_attempts
         (id, blockchain_transaction_id, attempt_no, tx_hash, nonce, max_fee_per_gas, max_priority_fee_per_gas, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'SUBMITTED')`,
        [uuidv4(), operationId, attemptNo, txHash, nonce, String(fees?.maxFeePerGas || ""), String(fees?.maxPriorityFeePerGas || "")]
      );
      await connection.query(
        `UPDATE blockchain_transactions SET status = 'SUBMITTED', tx_hash = ?, nonce = ?,
         max_fee_per_gas = ?, max_priority_fee_per_gas = ?,
         submitted_at = NOW(), last_checked_at = NOW(), failure_code = NULL, last_error = NULL
         WHERE id = ? AND status <> 'CONFIRMED'`,
        [txHash, nonce, String(fees?.maxFeePerGas || ""), String(fees?.maxPriorityFeePerGas || ""), operationId]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async markReplaced(operationId, { previousTxHash, txHash, nonce, fees }) {
    await this.pool.query(
      "UPDATE blockchain_transaction_attempts SET status = 'REPLACED' WHERE blockchain_transaction_id = ? AND tx_hash = ? AND status = 'SUBMITTED'",
      [operationId, previousTxHash]
    );
    return this.markSubmitted(operationId, { txHash, nonce, fees });
  }

  async markConfirmed(operationId, {
    txHash, receiptBlockNumber, receiptBlockHash, confirmationCount, gasUsed, result,
  }) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(
        `UPDATE blockchain_transactions SET status = 'CONFIRMED', tx_hash = ?,
         receipt_block_number = ?, receipt_block_hash = ?, confirmation_count = ?, gas_used = ?,
         result_payload = ?, confirmed_at = NOW(), last_checked_at = NOW(), failure_code = NULL, last_error = NULL
         WHERE id = ?`,
        [txHash, receiptBlockNumber, receiptBlockHash, confirmationCount, Number(gasUsed || 0), JSON.stringify(result || {}), operationId]
      );
      await connection.query(
        `UPDATE blockchain_transaction_attempts SET status = 'CONFIRMED', receipt_block_number = ?, receipt_block_hash = ?
         WHERE blockchain_transaction_id = ? AND tx_hash = ?`,
        [receiptBlockNumber, receiptBlockHash, operationId, txHash]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async markFailed(operationId, { code, error }) {
    await this.pool.query(
      `UPDATE blockchain_transactions SET status = 'FAILED', failure_code = ?, last_error = ?, last_checked_at = NOW()
       WHERE id = ? AND status <> 'CONFIRMED'`,
      [code || "CHAIN_DELIVERY_FAILED", String(error?.message || error || "Unknown error").slice(0, 2000), operationId]
    );
  }
}

module.exports = { ChainTransactionRepository };
