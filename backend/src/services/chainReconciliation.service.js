const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");

class ChainReconciliationService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.provider = options.provider;
    this.staleAfterMs = Number(options.staleAfterMs || 10 * 60 * 1000);
  }

  async issue(type, transaction, details) {
    await this.pool.query(
      `INSERT INTO operational_issues
       (id, issue_key, issue_type, severity, entity_type, entity_id, status, details)
       VALUES (?, ?, ?, 'CRITICAL', 'BLOCKCHAIN_TRANSACTION', ?, 'OPEN', ?)
       ON DUPLICATE KEY UPDATE details = VALUES(details), status = 'OPEN', detected_at = NOW(), resolved_at = NULL`,
      [uuidv4(), `${type}:${transaction.id}`, type, transaction.id, JSON.stringify(details)]
    );
  }

  async openCircuit(chainId, reason, details) {
    await this.pool.query(
      `INSERT INTO blockchain_circuit_breakers (chain_id, state, failure_count, reason_code, last_error, opened_at, retry_at)
       VALUES (?, 'OPEN', 1, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 5 MINUTE))
       ON DUPLICATE KEY UPDATE state = 'OPEN', failure_count = failure_count + 1,
        reason_code = VALUES(reason_code), last_error = VALUES(last_error), opened_at = NOW(), retry_at = VALUES(retry_at)`,
      [chainId, reason, JSON.stringify(details).slice(0, 2000)]
    );
  }

  async run() {
    if (!this.provider) throw new Error("Blockchain provider is required for reconciliation");
    const [transactions] = await this.pool.query(
      `SELECT id, status, tx_hash, chain_id, submitted_at, receipt_block_number, receipt_block_hash
       FROM blockchain_transactions WHERE status IN ('SUBMITTED','CONFIRMED') ORDER BY last_checked_at ASC LIMIT 500`
    );
    const summary = { checked: transactions.length, dropped: 0, reorged: 0, confirmationsUpdated: 0 };
    const head = await this.provider.getBlockNumber();
    for (const transaction of transactions) {
      const receipt = await this.provider.getTransactionReceipt(transaction.tx_hash);
      if (!receipt) {
        const stale = transaction.status === "CONFIRMED" || Date.now() - new Date(transaction.submitted_at || 0).getTime() >= this.staleAfterMs;
        if (stale) {
          await this.pool.query("UPDATE blockchain_transactions SET status = 'DROPPED', failure_code = 'CHAIN_TX_DROPPED', last_checked_at = NOW() WHERE id = ? AND status <> 'REORGED'", [transaction.id]);
          await this.issue("CHAIN_TX_DROPPED", transaction, { txHash: transaction.tx_hash });
          summary.dropped += 1;
        }
        continue;
      }
      const canonicalBlock = await this.provider.getBlock(receipt.blockNumber);
      const expectedHash = transaction.receipt_block_hash;
      if (transaction.status === "CONFIRMED" && (!canonicalBlock || canonicalBlock.hash !== expectedHash || receipt.blockHash !== expectedHash)) {
        const details = { txHash: transaction.tx_hash, expectedHash, actualHash: canonicalBlock?.hash || receipt.blockHash };
        await this.pool.query("UPDATE blockchain_transactions SET status = 'REORGED', failure_code = 'CHAIN_REORG', last_checked_at = NOW() WHERE id = ?", [transaction.id]);
        await this.issue("CHAIN_REORG", transaction, details);
        await this.openCircuit(transaction.chain_id, "CHAIN_REORG", details);
        summary.reorged += 1;
        continue;
      }
      const confirmations = Math.max(0, Number(head) - Number(receipt.blockNumber) + 1);
      await this.pool.query("UPDATE blockchain_transactions SET confirmation_count = ?, last_checked_at = NOW() WHERE id = ?", [confirmations, transaction.id]);
      summary.confirmationsUpdated += 1;
    }
    return summary;
  }
}

module.exports = { ChainReconciliationService };
