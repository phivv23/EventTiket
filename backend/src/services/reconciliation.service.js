const { v4: uuidv4 } = require("uuid");
const pool = require("../config/database");

const DETECTORS = [
  {
    key: "paymentMismatch", issueType: "PAYMENT_MISMATCH", severity: "CRITICAL", entityType: "ORDER",
    sql: `/* PAYMENT_RECONCILIATION */
      SELECT o.id AS entity_id,
       JSON_OBJECT('orderAmount', o.final_amount, 'paymentAmount', p.amount, 'currency', p.currency, 'orderStatus', o.status) AS details
      FROM orders o JOIN payments p ON p.order_id = o.id AND p.status = 'SUCCESS'
      WHERE p.amount <> o.final_amount OR p.currency <> 'VND'
         OR o.status IN ('PENDING_PAYMENT','EXPIRED','CANCELLED')`,
  },
  {
    key: "ledgerImbalance", issueType: "LEDGER_IMBALANCE", severity: "CRITICAL", entityType: "LEDGER_TRANSACTION",
    sql: `/* LEDGER_RECONCILIATION */
      SELECT lt.id AS entity_id,
       JSON_OBJECT('debit', SUM(CASE WHEN le.direction='DEBIT' THEN le.amount ELSE 0 END),
                   'credit', SUM(CASE WHEN le.direction='CREDIT' THEN le.amount ELSE 0 END)) AS details
      FROM ledger_transactions lt JOIN ledger_entries le ON le.ledger_transaction_id = lt.id
      GROUP BY lt.id
      HAVING SUM(CASE WHEN le.direction='DEBIT' THEN le.amount ELSE 0 END)
          <> SUM(CASE WHEN le.direction='CREDIT' THEN le.amount ELSE 0 END)`,
  },
  {
    key: "fulfillmentTimeout", issueType: "FULFILLMENT_TIMEOUT", severity: "CRITICAL", entityType: "ORDER",
    sql: `/* FULFILLMENT_RECONCILIATION */
      SELECT id AS entity_id, JSON_OBJECT('status', status, 'fulfillingAt', fulfilling_at) AS details
      FROM orders WHERE status = 'FULFILLING'
       AND fulfilling_at < DATE_SUB(NOW(), INTERVAL 30 MINUTE)`,
  },
  {
    key: "refundPending", issueType: "REFUND_PENDING", severity: "WARNING", entityType: "REFUND",
    sql: `/* REFUND_RECONCILIATION */
      SELECT id AS entity_id, JSON_OBJECT('status', status, 'createdAt', created_at) AS details
      FROM refunds WHERE status IN ('REQUESTED','APPROVED','PENDING_PROVIDER')
       AND created_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)`,
  },
  {
    key: "outboxChainMismatch", issueType: "OUTBOX_CHAIN_MISMATCH", severity: "CRITICAL", entityType: "OUTBOX_EVENT",
    sql: `/* OUTBOX_RECONCILIATION */
      SELECT oe.id AS entity_id, JSON_OBJECT('eventType', oe.event_type, 'aggregateId', oe.aggregate_id) AS details
      FROM outbox_events oe LEFT JOIN blockchain_transactions bt
        ON bt.entity_id = oe.aggregate_id AND bt.status = 'CONFIRMED'
      WHERE oe.status = 'PROCESSED' AND oe.event_type IN ('MINT_RTB','REGISTER_TICKET','MARK_TICKET_USED')
        AND bt.id IS NULL`,
  },
  {
    key: "providerTimeout", issueType: "PROVIDER_TIMEOUT", severity: "WARNING", entityType: "PAYMENT_ATTEMPT",
    sql: `/* PROVIDER_RECONCILIATION */
      SELECT id AS entity_id, JSON_OBJECT('status', status, 'lastError', last_error) AS details
      FROM payment_attempts WHERE status = 'FAILED' AND last_error LIKE '%timeout%'`,
  },
  {
    key: "resalePaymentMismatch", issueType: "RESALE_PAYMENT_MISMATCH", severity: "CRITICAL", entityType: "RESALE_ORDER",
    sql: `/* RESALE_PAYMENT_RECONCILIATION */
      SELECT ro.id AS entity_id,
       JSON_OBJECT('orderAmount', ro.gross_amount, 'paymentAmount', rp.amount, 'currency', rp.currency, 'status', ro.status) AS details
      FROM resale_orders ro JOIN resale_payments rp ON rp.resale_order_id = ro.id
      WHERE rp.amount <> ro.gross_amount OR rp.currency <> ro.currency
         OR ro.status IN ('PAYMENT_PENDING','EXPIRED','CANCELLED')`,
  },
  {
    key: "resaleChainTimeout", issueType: "RESALE_CHAIN_TIMEOUT", severity: "CRITICAL", entityType: "RESALE_ORDER",
    sql: `/* RESALE_CHAIN_RECONCILIATION */
      SELECT id AS entity_id,
       JSON_OBJECT('status', status, 'chainSubmittedAt', chain_submitted_at, 'listingId', listing_id) AS details
      FROM resale_orders WHERE status = 'PENDING_CHAIN'
       AND chain_submitted_at < DATE_SUB(NOW(), INTERVAL 30 MINUTE)`,
  },
  {
    key: "resaleRefundPending", issueType: "RESALE_REFUND_PENDING", severity: "CRITICAL", entityType: "RESALE_ORDER",
    sql: `/* RESALE_REFUND_RECONCILIATION */
      SELECT id AS entity_id, JSON_OBJECT('status', status, 'failureCode', failure_code) AS details
      FROM resale_orders WHERE status IN ('COMPENSATING','REFUND_PENDING')
       AND compensating_at < DATE_SUB(NOW(), INTERVAL 30 MINUTE)`,
  },
  {
    key: "resalePayoutPending", issueType: "RESALE_PAYOUT_PENDING", severity: "WARNING", entityType: "RESALE_ORDER",
    sql: `/* RESALE_PAYOUT_RECONCILIATION */
      SELECT id AS entity_id, JSON_OBJECT('payoutStatus', payout_status, 'settledAt', settled_at) AS details
      FROM resale_orders WHERE status = 'SETTLED' AND payout_status IN ('ELIGIBLE','APPROVED')
       AND settled_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)`,
  },
];

class ReconciliationService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
  }

  async upsertIssue(detector, row) {
    const issueKey = `${detector.issueType}:${row.entity_id}`;
    const details = typeof row.details === "string" ? row.details : JSON.stringify(row.details || {});
    await this.pool.query(
      `INSERT INTO operational_issues
       (id, issue_key, issue_type, severity, entity_type, entity_id, status, details)
       VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)
       ON DUPLICATE KEY UPDATE severity = VALUES(severity), details = VALUES(details),
        status = IF(status = 'RESOLVED', 'OPEN', status), detected_at = NOW(), resolved_at = NULL`,
      [uuidv4(), issueKey, detector.issueType, detector.severity, detector.entityType, String(row.entity_id), details]
    );
  }

  async run() {
    const summary = {};
    let total = 0;
    for (const detector of DETECTORS) {
      const [rows] = await this.pool.query(detector.sql);
      summary[detector.key] = rows.length;
      total += rows.length;
      for (const row of rows) await this.upsertIssue(detector, row);
    }
    return { ...summary, total };
  }

  async listIssues({ status = "OPEN", limit = 100 } = {}) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 100, 500));
    const [rows] = await this.pool.query(
      `SELECT id, issue_type, severity, entity_type, entity_id, status, details, detected_at, resolved_at
       FROM operational_issues WHERE status = ? ORDER BY FIELD(severity,'CRITICAL','WARNING','INFO'), detected_at ASC
       LIMIT ?`,
      [status, safeLimit]
    );
    return rows;
  }
}

module.exports = new ReconciliationService();
module.exports.ReconciliationService = ReconciliationService;
module.exports.DETECTORS = DETECTORS;
