-- M3: durable blockchain delivery lifecycle, nonce allocation and circuit breaker.

ALTER TABLE `outbox_events`
  ADD COLUMN `processed_at` DATETIME NULL,
  ADD INDEX `idx_outbox_processed_at` (`status`, `processed_at`);

ALTER TABLE `blockchain_transactions`
  MODIFY COLUMN `status` ENUM('PENDING','SUBMITTED','CONFIRMED','REPLACED','DROPPED','REORGED','FAILED') NOT NULL DEFAULT 'PENDING',
  ADD COLUMN `event_key` VARCHAR(191) NULL,
  ADD COLUMN `outbox_event_id` VARCHAR(36) NULL,
  ADD COLUMN `contract_address` VARCHAR(42) NULL,
  ADD COLUMN `relayer_address` VARCHAR(42) NULL,
  ADD COLUMN `nonce` BIGINT UNSIGNED NULL,
  ADD COLUMN `max_fee_per_gas` VARCHAR(78) NULL,
  ADD COLUMN `max_priority_fee_per_gas` VARCHAR(78) NULL,
  ADD COLUMN `calldata_hash` CHAR(66) NULL,
  ADD COLUMN `release_id` CHAR(64) NULL,
  ADD COLUMN `required_confirmations` INT UNSIGNED NOT NULL DEFAULT 1,
  ADD COLUMN `confirmation_count` INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN `receipt_block_number` BIGINT UNSIGNED NULL,
  ADD COLUMN `receipt_block_hash` CHAR(66) NULL,
  ADD COLUMN `submitted_at` DATETIME NULL,
  ADD COLUMN `last_checked_at` DATETIME NULL,
  ADD COLUMN `failure_code` VARCHAR(100) NULL,
  ADD COLUMN `last_error` VARCHAR(2000) NULL,
  ADD COLUMN `result_payload` JSON NULL;

UPDATE `blockchain_transactions`
SET `event_key` = CONCAT('LEGACY:', `id`)
WHERE `event_key` IS NULL;

ALTER TABLE `blockchain_transactions`
  MODIFY COLUMN `event_key` VARCHAR(191) NOT NULL,
  ADD UNIQUE KEY `uq_blockchain_event_key` (`event_key`),
  ADD INDEX `idx_blockchain_pending_receipt` (`status`, `submitted_at`, `last_checked_at`),
  ADD INDEX `idx_blockchain_nonce` (`chain_id`, `relayer_address`, `nonce`),
  ADD CONSTRAINT `fk_blockchain_outbox` FOREIGN KEY (`outbox_event_id`) REFERENCES `outbox_events`(`id`) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS `blockchain_transaction_attempts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `blockchain_transaction_id` VARCHAR(36) NOT NULL,
  `attempt_no` INT UNSIGNED NOT NULL,
  `tx_hash` VARCHAR(66) NOT NULL,
  `nonce` BIGINT UNSIGNED NOT NULL,
  `max_fee_per_gas` VARCHAR(78) NULL,
  `max_priority_fee_per_gas` VARCHAR(78) NULL,
  `status` ENUM('SUBMITTED','CONFIRMED','REPLACED','DROPPED','FAILED') NOT NULL DEFAULT 'SUBMITTED',
  `submitted_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `receipt_block_number` BIGINT UNSIGNED NULL,
  `receipt_block_hash` CHAR(66) NULL,
  `last_error` VARCHAR(2000) NULL,
  UNIQUE KEY `uq_blockchain_attempt_hash` (`tx_hash`),
  UNIQUE KEY `uq_blockchain_attempt_number` (`blockchain_transaction_id`, `attempt_no`),
  INDEX `idx_blockchain_attempt_nonce` (`nonce`, `status`),
  FOREIGN KEY (`blockchain_transaction_id`) REFERENCES `blockchain_transactions`(`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `relayer_nonces` (
  `chain_id` INT NOT NULL,
  `relayer_address` VARCHAR(42) NOT NULL,
  `next_nonce` BIGINT UNSIGNED NOT NULL,
  `version` INT UNSIGNED NOT NULL DEFAULT 0,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`chain_id`, `relayer_address`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `blockchain_circuit_breakers` (
  `chain_id` INT PRIMARY KEY,
  `state` ENUM('CLOSED','OPEN','HALF_OPEN') NOT NULL DEFAULT 'CLOSED',
  `failure_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `reason_code` VARCHAR(100) NULL,
  `last_error` VARCHAR(2000) NULL,
  `opened_at` DATETIME NULL,
  `retry_at` DATETIME NULL,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `operational_issues`
  MODIFY COLUMN `issue_type` ENUM(
    'PAYMENT_MISMATCH','PROVIDER_TIMEOUT','LEDGER_IMBALANCE','FULFILLMENT_TIMEOUT',
    'REFUND_PENDING','OUTBOX_CHAIN_MISMATCH','CHAIN_TX_DROPPED','CHAIN_REORG',
    'CHAIN_CIRCUIT','RELAYER_LOW_BALANCE','RELEASE_MISMATCH'
  ) NOT NULL;
