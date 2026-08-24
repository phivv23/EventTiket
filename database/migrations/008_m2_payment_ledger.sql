-- M2: commercial order lifecycle, immutable double-entry ledger and operations queues.

ALTER TABLE `orders`
  MODIFY COLUMN `status` ENUM(
    'PENDING','PENDING_PAYMENT','PAID','FULFILLING','FULFILLED',
    'CANCELLED','EXPIRED','FAILED','FULFILLMENT_FAILED',
    'REFUND_PENDING','REFUNDED','REFUND_FAILED'
  ) NOT NULL DEFAULT 'PENDING_PAYMENT';

UPDATE `orders` SET `status` = 'PENDING_PAYMENT' WHERE `status` = 'PENDING';

ALTER TABLE `orders`
  MODIFY COLUMN `status` ENUM(
    'PENDING_PAYMENT','PAID','FULFILLING','FULFILLED',
    'CANCELLED','EXPIRED','FAILED','FULFILLMENT_FAILED',
    'REFUND_PENDING','REFUNDED','REFUND_FAILED'
  ) NOT NULL DEFAULT 'PENDING_PAYMENT',
  ADD COLUMN `status_version` INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN `paid_at` DATETIME NULL,
  ADD COLUMN `fulfilling_at` DATETIME NULL,
  ADD COLUMN `fulfilled_at` DATETIME NULL,
  ADD COLUMN `cancelled_at` DATETIME NULL,
  ADD COLUMN `inventory_released_at` DATETIME NULL,
  ADD COLUMN `failure_code` VARCHAR(100) NULL,
  ADD COLUMN `seat_lock_token_hash` CHAR(64) NULL,
  ADD COLUMN `lock_expires_at` DATETIME NULL;

ALTER TABLE `payment_attempts`
  ADD COLUMN `attempt_no` INT UNSIGNED NOT NULL DEFAULT 1,
  ADD COLUMN `last_error` VARCHAR(1000) NULL,
  ADD COLUMN `completed_at` DATETIME NULL;

ALTER TABLE `outbox_events` ADD COLUMN `event_key` VARCHAR(191) NULL;
UPDATE `outbox_events`
SET `event_key` = CONCAT(`event_type`, ':', `aggregate_type`, ':', `aggregate_id`, ':', `id`)
WHERE `event_key` IS NULL;
ALTER TABLE `outbox_events`
  MODIFY COLUMN `event_key` VARCHAR(191) NOT NULL,
  ADD UNIQUE KEY `uq_outbox_event_key` (`event_key`);

ALTER TABLE `rtbs`
  MODIFY COLUMN `status` ENUM('DRAFT','MINTED','LISTED','TRANSFERRED','SOLD','CONVERSION_ELIGIBLE','CONVERSION_PENDING','BURNED','EXPIRED','FAILED','REFUNDED') NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN `quarantined_at` DATETIME NULL,
  ADD COLUMN `quarantine_reason` VARCHAR(100) NULL;
ALTER TABLE `rtts`
  ADD COLUMN `quarantined_at` DATETIME NULL,
  ADD COLUMN `quarantine_reason` VARCHAR(100) NULL;
ALTER TABLE `tickets`
  ADD COLUMN `quarantined_at` DATETIME NULL,
  ADD COLUMN `quarantine_reason` VARCHAR(100) NULL;

CREATE TABLE IF NOT EXISTS `order_status_history` (
  `id` VARCHAR(36) PRIMARY KEY,
  `order_id` VARCHAR(36) NOT NULL,
  `from_status` VARCHAR(40) NULL,
  `to_status` VARCHAR(40) NOT NULL,
  `actor_user_id` VARCHAR(36) NULL,
  `reason` VARCHAR(255) NULL,
  `metadata` JSON NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_order_history` (`order_id`, `created_at`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ledger_transactions` (
  `id` VARCHAR(36) PRIMARY KEY,
  `idempotency_key` VARCHAR(191) NOT NULL UNIQUE,
  `journal_type` ENUM('CHARGE','REFUND','PAYOUT','ADJUSTMENT') NOT NULL,
  `reference_type` VARCHAR(40) NOT NULL,
  `reference_id` VARCHAR(36) NOT NULL,
  `order_id` VARCHAR(36) NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `metadata` JSON NULL,
  `posted_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_ledger_reference` (`reference_type`, `reference_id`),
  INDEX `idx_ledger_order` (`order_id`, `posted_at`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ledger_entries` (
  `id` VARCHAR(36) PRIMARY KEY,
  `ledger_transaction_id` VARCHAR(36) NOT NULL,
  `account_code` VARCHAR(80) NOT NULL,
  `direction` ENUM('DEBIT','CREDIT') NOT NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_ledger_entries_account` (`account_code`, `created_at`),
  FOREIGN KEY (`ledger_transaction_id`) REFERENCES `ledger_transactions`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_ledger_entry_positive` CHECK (`amount` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `refunds` (
  `id` VARCHAR(36) PRIMARY KEY,
  `idempotency_key` VARCHAR(191) NOT NULL UNIQUE,
  `order_id` VARCHAR(36) NOT NULL,
  `payment_id` VARCHAR(36) NOT NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `original_amount` DECIMAL(15,2) NOT NULL,
  `original_fee` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `reason` VARCHAR(500) NOT NULL,
  `status` ENUM('REQUESTED','APPROVED','PENDING_PROVIDER','COMPLETED','FAILED','CANCELLED') NOT NULL DEFAULT 'REQUESTED',
  `requested_by` VARCHAR(36) NOT NULL,
  `approved_by` VARCHAR(36) NULL,
  `provider_reference` VARCHAR(191) NULL,
  `failure_reason` VARCHAR(1000) NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `approved_at` DATETIME NULL,
  `completed_at` DATETIME NULL,
  UNIQUE KEY `uq_refunds_provider_reference` (`provider_reference`),
  INDEX `idx_refunds_status_time` (`status`, `created_at`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_refund_positive` CHECK (`amount` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payouts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `idempotency_key` VARCHAR(191) NOT NULL UNIQUE,
  `organizer_id` VARCHAR(36) NOT NULL,
  `period_start` DATE NOT NULL,
  `period_end` DATE NOT NULL,
  `gross_amount` DECIMAL(15,2) NOT NULL,
  `fee_amount` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `reserve_amount` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `net_amount` DECIMAL(15,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `status` ENUM('DRAFT','APPROVED','PROCESSING','PAID','FAILED') NOT NULL DEFAULT 'DRAFT',
  `approved_by` VARCHAR(36) NULL,
  `provider_reference` VARCHAR(191) NULL,
  `payment_proof` TEXT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `paid_at` DATETIME NULL,
  UNIQUE KEY `uq_payout_provider_reference` (`provider_reference`),
  INDEX `idx_payout_organizer_period` (`organizer_id`, `period_start`, `period_end`),
  FOREIGN KEY (`organizer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_payout_net_nonnegative` CHECK (`net_amount` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `operational_issues` (
  `id` VARCHAR(36) PRIMARY KEY,
  `issue_key` VARCHAR(191) NOT NULL UNIQUE,
  `issue_type` ENUM('PAYMENT_MISMATCH','PROVIDER_TIMEOUT','LEDGER_IMBALANCE','FULFILLMENT_TIMEOUT','REFUND_PENDING','OUTBOX_CHAIN_MISMATCH') NOT NULL,
  `severity` ENUM('INFO','WARNING','CRITICAL') NOT NULL DEFAULT 'WARNING',
  `entity_type` VARCHAR(40) NOT NULL,
  `entity_id` VARCHAR(191) NOT NULL,
  `status` ENUM('OPEN','ACKNOWLEDGED','RESOLVED','IGNORED') NOT NULL DEFAULT 'OPEN',
  `details` JSON NULL,
  `detected_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `resolved_at` DATETIME NULL,
  INDEX `idx_operational_queue` (`status`, `severity`, `detected_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TRIGGER `block_ledger_transactions_update`
BEFORE UPDATE ON `ledger_transactions` FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ledger_transactions are immutable';

CREATE TRIGGER `block_ledger_transactions_delete`
BEFORE DELETE ON `ledger_transactions` FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ledger_transactions are immutable';

CREATE TRIGGER `block_ledger_entries_update`
BEFORE UPDATE ON `ledger_entries` FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ledger_entries are immutable';

CREATE TRIGGER `block_ledger_entries_delete`
BEFORE DELETE ON `ledger_entries` FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ledger_entries are immutable';
