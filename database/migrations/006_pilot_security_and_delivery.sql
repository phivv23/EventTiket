CREATE TABLE IF NOT EXISTS `refresh_sessions` (
  `id` VARCHAR(36) PRIMARY KEY, `user_id` VARCHAR(36) NOT NULL,
  `token_hash` CHAR(64) NOT NULL UNIQUE, `expires_at` DATETIME NOT NULL,
  `revoked_at` DATETIME NULL, `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_refresh_user_active` (`user_id`, `revoked_at`, `expires_at`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `scanner_devices` (
  `id` VARCHAR(100) PRIMARY KEY, `name` VARCHAR(150) NOT NULL,
  `status` ENUM('ACTIVE','REVOKED') NOT NULL DEFAULT 'ACTIVE',
  `last_seen_at` DATETIME NULL, `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `staff_gate_assignments` (
  `id` VARCHAR(36) PRIMARY KEY, `staff_id` VARCHAR(36) NOT NULL,
  `event_id` VARCHAR(36) NOT NULL, `gate_id` VARCHAR(100) NOT NULL,
  `device_id` VARCHAR(100) NULL, `active` BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY `uq_staff_event_gate` (`staff_id`,`event_id`,`gate_id`),
  FOREIGN KEY (`staff_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`device_id`) REFERENCES `scanner_devices`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `offline_scan_receipts` (
  `scan_id` VARCHAR(100) PRIMARY KEY, `device_id` VARCHAR(100) NOT NULL,
  `ticket_id` VARCHAR(36) NOT NULL, `event_id` VARCHAR(36) NOT NULL,
  `gate_id` VARCHAR(100) NOT NULL,
  `result` ENUM('SUCCESS','CONFLICT','REJECTED') NOT NULL,
  `scanned_at` DATETIME NOT NULL, `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_offline_ticket_time` (`ticket_id`,`scanned_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `webhook_logs` (
  `id` VARCHAR(36) PRIMARY KEY, `gateway` VARCHAR(30) NOT NULL,
  `event_type` VARCHAR(80) NOT NULL, `payload` JSON NULL,
  `processed` BOOLEAN NOT NULL DEFAULT FALSE,
  `idempotency_key` VARCHAR(191) NOT NULL UNIQUE,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `payments` ADD UNIQUE KEY `uq_payments_transaction` (`transaction_id`);
ALTER TABLE `orders` ADD COLUMN `payos_order_code` VARCHAR(20) NULL, ADD UNIQUE KEY `uq_orders_payos_code` (`payos_order_code`);
ALTER TABLE `outbox_events`
  ADD COLUMN `next_retry_at` DATETIME NULL,
  ADD COLUMN `processing_started_at` DATETIME NULL,
  ADD COLUMN `last_error` TEXT NULL,
  ADD COLUMN `dead_lettered_at` DATETIME NULL;

ALTER TABLE `rtbs` MODIFY COLUMN `status` ENUM('DRAFT','MINTED','LISTED','TRANSFERRED','SOLD','CONVERSION_ELIGIBLE','CONVERSION_PENDING','BURNED','EXPIRED','FAILED') NOT NULL DEFAULT 'DRAFT';
ALTER TABLE `rtts`
  MODIFY COLUMN `status` ENUM('PENDING_CHAIN','MINTED','LISTED','TRANSFER_PENDING','TRANSFERRED','SOLD','ASSIGNED','CONVERTED_TO_TICKET','CANCELLED','FAILED') NOT NULL DEFAULT 'PENDING_CHAIN',
  ADD COLUMN `pending_owner_wallet` VARCHAR(42) NULL;
ALTER TABLE `listings` MODIFY COLUMN `status` ENUM('ACTIVE','PENDING_PAYMENT','PENDING_CHAIN','SOLD','CANCELLED','EXPIRED','FAILED','COMPENSATING') NOT NULL DEFAULT 'ACTIVE';
