const { v4: uuidv4 } = require("uuid");
const {
  assertBalanced,
  buildChargeEntries,
  buildRefundEntries,
  buildPayoutEntries,
} = require("../domain/ledger");

class LedgerService {
  async postJournal(connection, {
    idempotencyKey,
    journalType,
    referenceType,
    referenceId,
    orderId = null,
    currency = "VND",
    entries,
    metadata = null,
  }) {
    assertBalanced(entries);
    const transactionId = uuidv4();
    const [insert] = await connection.query(
      `INSERT IGNORE INTO ledger_transactions
       (id, idempotency_key, journal_type, reference_type, reference_id, order_id, currency, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [transactionId, idempotencyKey, journalType, referenceType, referenceId, orderId, currency, metadata ? JSON.stringify(metadata) : null]
    );
    const [rows] = await connection.query(
      "SELECT id FROM ledger_transactions WHERE idempotency_key = ?",
      [idempotencyKey]
    );
    if (!rows.length) throw new Error("Ledger transaction could not be claimed");
    const ledgerTransactionId = rows[0].id;
    if (Number(insert.affectedRows) === 0) return { ledgerTransactionId, idempotent: true };

    for (const entry of entries) {
      await connection.query(
        `INSERT INTO ledger_entries
         (id, ledger_transaction_id, account_code, direction, amount, currency)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [uuidv4(), ledgerTransactionId, entry.accountCode, entry.direction, entry.amount, currency]
      );
    }
    return { ledgerTransactionId, idempotent: false };
  }

  postCharge(connection, { orderId, paymentId, amount, platformFeeRate = 0.05, currency = "VND" }) {
    return this.postJournal(connection, {
      idempotencyKey: `CHARGE:${paymentId}`,
      journalType: "CHARGE",
      referenceType: "PAYMENT",
      referenceId: paymentId,
      orderId,
      currency,
      entries: buildChargeEntries({ amount, platformFeeRate }),
    });
  }

  postRefund(connection, { orderId, refundId, amount, originalAmount, originalFee, currency = "VND" }) {
    return this.postJournal(connection, {
      idempotencyKey: `REFUND:${refundId}`,
      journalType: "REFUND",
      referenceType: "REFUND",
      referenceId: refundId,
      orderId,
      currency,
      entries: buildRefundEntries({ refundAmount: amount, originalAmount, originalFee }),
    });
  }

  postPayout(connection, { payoutId, amount, currency = "VND", metadata = null }) {
    return this.postJournal(connection, {
      idempotencyKey: `PAYOUT:${payoutId}`,
      journalType: "PAYOUT",
      referenceType: "PAYOUT",
      referenceId: payoutId,
      currency,
      entries: buildPayoutEntries({ amount }),
      metadata,
    });
  }
}

module.exports = new LedgerService();
module.exports.LedgerService = LedgerService;
