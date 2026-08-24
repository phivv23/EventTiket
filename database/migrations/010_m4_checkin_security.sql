ALTER TABLE `scanner_devices`
  ADD COLUMN `public_key_pem` TEXT NULL,
  ADD COLUMN `key_algorithm` VARCHAR(20) NOT NULL DEFAULT 'Ed25519',
  ADD COLUMN `provisioned_by` VARCHAR(36) NULL,
  ADD COLUMN `revoked_at` DATETIME NULL,
  ADD COLUMN `last_sequence` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN `last_scanned_at` DATETIME NULL,
  ADD CONSTRAINT `fk_scanner_provisioner` FOREIGN KEY (`provisioned_by`) REFERENCES `users`(`id`) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS `offline_catalogs` (
  `id` VARCHAR(36) PRIMARY KEY,
  `revision` CHAR(64) NOT NULL,
  `event_id` VARCHAR(36) NOT NULL,
  `gate_id` VARCHAR(100) NOT NULL,
  `device_id` VARCHAR(100) NOT NULL,
  `catalog_hash` CHAR(64) NOT NULL,
  `signed_payload` JSON NOT NULL,
  `issued_at` DATETIME NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `status` ENUM('ACTIVE','EXPIRED','REVOKED') NOT NULL DEFAULT 'ACTIVE',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_catalog_scope_revision` (`event_id`,`gate_id`,`device_id`,`revision`),
  UNIQUE KEY `uq_catalog_hash` (`catalog_hash`),
  INDEX `idx_catalog_device_window` (`device_id`,`status`,`expires_at`),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`device_id`) REFERENCES `scanner_devices`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `offline_scan_receipts`
  ADD COLUMN `catalog_revision` CHAR(64) NULL,
  ADD COLUMN `sequence` BIGINT UNSIGNED NULL,
  ADD COLUMN `qr_hash` CHAR(64) NULL,
  ADD COLUMN `device_signature` TEXT NULL,
  ADD COLUMN `correlation_id` VARCHAR(100) NULL,
  ADD COLUMN `reason_code` VARCHAR(80) NULL,
  ADD COLUMN `response_payload` JSON NULL,
  ADD UNIQUE KEY `uq_offline_device_sequence` (`device_id`,`sequence`);

CREATE TABLE IF NOT EXISTS `checkin_attempts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `scan_id` VARCHAR(100) NOT NULL,
  `ticket_id` VARCHAR(36) NULL,
  `event_id` VARCHAR(36) NULL,
  `gate_id` VARCHAR(100) NOT NULL,
  `device_id` VARCHAR(100) NULL,
  `staff_id` VARCHAR(36) NOT NULL,
  `source` ENUM('ONLINE','OFFLINE') NOT NULL,
  `result` ENUM('PROCESSING','SUCCESS','REJECTED','CONFLICT') NOT NULL,
  `reason_code` VARCHAR(80) NULL,
  `reason` VARCHAR(255) NULL,
  `qr_hash` CHAR(64) NULL,
  `correlation_id` VARCHAR(100) NULL,
  `response_payload` JSON NULL,
  `scanned_at` DATETIME NOT NULL,
  `reported_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_checkin_scan_id` (`scan_id`),
  INDEX `idx_checkin_attempt_event` (`event_id`,`scanned_at`),
  INDEX `idx_checkin_attempt_device` (`device_id`,`reported_at`),
  FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`device_id`) REFERENCES `scanner_devices`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`staff_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `checkins` MODIFY COLUMN `gate_id` VARCHAR(100) NOT NULL;

ALTER TABLE `operational_issues`
  MODIFY COLUMN `issue_type` ENUM(
    'PAYMENT_MISMATCH','PROVIDER_TIMEOUT','LEDGER_IMBALANCE','FULFILLMENT_TIMEOUT',
    'REFUND_PENDING','OUTBOX_CHAIN_MISMATCH','CHAIN_TX_DROPPED','CHAIN_REORG',
    'CHAIN_CIRCUIT','RELAYER_LOW_BALANCE','RELEASE_MISMATCH','CHECKIN_CONFLICT'
  ) NOT NULL;
