const { v4: uuidv4 } = require("uuid");
const {
  assertBalanced,
  buildChargeEntries,
  buildRefundEntries,
  buildPayoutEntries,
} = require("../domain/ledger");
const {
  buildResaleEscrowEntries,
  buildResaleSettlementEntries,
  buildResaleRefundEntries,
  buildSellerPayoutEntries,
} = require("../domain/resale");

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

  postResaleEscrow(connection, { resaleOrderId, paymentId, amount, currency = "VND" }) {
    return this.postJournal(connection, {
      idempotencyKey: `RESALE_ESCROW:${paymentId}`,
      journalType: "RESALE_ESCROW",
      referenceType: "RESALE_PAYMENT",
      referenceId: paymentId,
      currency,
      entries: buildResaleEscrowEntries({ amount }),
      metadata: { resaleOrderId },
    });
  }

  postResaleSettlement(connection, { resaleOrderId, grossAmount, platformFeeAmount, organizerRoyaltyAmount, sellerNetAmount, currency = "VND" }) {
    return this.postJournal(connection, {
      idempotencyKey: `RESALE_SETTLEMENT:${resaleOrderId}`,
      journalType: "RESALE_SETTLEMENT",
      referenceType: "RESALE_ORDER",
      referenceId: resaleOrderId,
      currency,
      entries: buildResaleSettlementEntries({ grossAmount, platformFeeAmount, organizerRoyaltyAmount, sellerNetAmount }),
    });
  }

  postResaleRefund(connection, { resaleOrderId, refundId, amount, currency = "VND" }) {
    return this.postJournal(connection, {
      idempotencyKey: `RESALE_REFUND:${refundId}`,
      journalType: "RESALE_REFUND",
      referenceType: "RESALE_REFUND",
      referenceId: refundId,
      currency,
      entries: buildResaleRefundEntries({ amount }),
      metadata: { resaleOrderId },
    });
  }

  postSellerPayout(connection, { resaleOrderId, payoutId, amount, currency = "VND" }) {
    return this.postJournal(connection, {
      idempotencyKey: `SELLER_PAYOUT:${payoutId}`,
      journalType: "SELLER_PAYOUT",
      referenceType: "RESALE_PAYOUT",
      referenceId: payoutId,
      currency,
      entries: buildSellerPayoutEntries({ amount }),
      metadata: { resaleOrderId },
    });
  }
}

module.exports = new LedgerService();
module.exports.LedgerService = LedgerService;
