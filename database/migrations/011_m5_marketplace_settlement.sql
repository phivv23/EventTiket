-- M5: secondary marketplace reservation, escrow settlement, compensation and seller payout.

CREATE TABLE IF NOT EXISTS `resale_orders` (
  `id` VARCHAR(36) PRIMARY KEY,
  `order_code` VARCHAR(32) NOT NULL,
  `idempotency_key` VARCHAR(191) NOT NULL,
  `listing_id` VARCHAR(36) NOT NULL,
  `event_id` VARCHAR(36) NOT NULL,
  `asset_id` VARCHAR(36) NOT NULL,
  `buyer_user_id` VARCHAR(36) NOT NULL,
  `seller_user_id` VARCHAR(36) NOT NULL,
  `buyer_wallet` VARCHAR(42) NOT NULL,
  `seller_wallet` VARCHAR(42) NOT NULL,
  `gross_amount` DECIMAL(15,2) NOT NULL,
  `platform_fee_amount` DECIMAL(15,2) NOT NULL,
  `organizer_royalty_amount` DECIMAL(15,2) NOT NULL,
  `seller_net_amount` DECIMAL(15,2) NOT NULL,
  `original_price_snapshot` DECIMAL(15,2) NOT NULL,
  `max_price_multiplier_snapshot` DECIMAL(5,2) NOT NULL,
  `platform_fee_percent_snapshot` DECIMAL(5,2) NOT NULL,
  `organizer_royalty_percent_snapshot` DECIMAL(5,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `status` ENUM(
    'PAYMENT_PENDING','PAID','PENDING_CHAIN','SETTLED','COMPENSATING',
    'REFUND_PENDING','REFUNDED','EXPIRED','CANCELLED'
  ) NOT NULL DEFAULT 'PAYMENT_PENDING',
  `payout_status` ENUM('BLOCKED','ELIGIBLE','APPROVED','PAID','FAILED') NOT NULL DEFAULT 'BLOCKED',
  `status_version` INT UNSIGNED NOT NULL DEFAULT 0,
  `expires_at` DATETIME NOT NULL,
  `paid_at` DATETIME NULL,
  `chain_submitted_at` DATETIME NULL,
  `settled_at` DATETIME NULL,
  `compensating_at` DATETIME NULL,
  `refunded_at` DATETIME NULL,
  `failure_code` VARCHAR(100) NULL,
  `failure_reason` VARCHAR(1000) NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_resale_order_code` (`order_code`),
  UNIQUE KEY `uq_resale_order_idempotency` (`buyer_user_id`,`idempotency_key`),
  INDEX `idx_resale_listing_status` (`listing_id`,`status`),
  INDEX `idx_resale_buyer_time` (`buyer_user_id`,`created_at`),
  INDEX `idx_resale_seller_payout` (`seller_user_id`,`payout_status`,`settled_at`),
  INDEX `idx_resale_expiry` (`status`,`expires_at`),
  FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`asset_id`) REFERENCES `rtts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`buyer_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`seller_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_resale_positive_gross` CHECK (`gross_amount` > 0),
  CONSTRAINT `chk_resale_money_balance` CHECK (
    `gross_amount` = `platform_fee_amount` + `organizer_royalty_amount` + `seller_net_amount`
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `listings`
  ADD COLUMN `reserved_order_id` VARCHAR(36) NULL,
  ADD COLUMN `reserved_at` DATETIME NULL,
  ADD COLUMN `chain_listing_id` BIGINT UNSIGNED NULL,
  ADD COLUMN `chain_list_tx_hash` VARCHAR(66) NULL,
  ADD COLUMN `chain_listed_at` DATETIME NULL,
  ADD COLUMN `pending_action` ENUM('LISTING','SALE','CANCEL') NULL,
  ADD COLUMN `status_version` INT UNSIGNED NOT NULL DEFAULT 0,
  ADD UNIQUE KEY `uq_listing_chain_id` (`chain_listing_id`),
  ADD UNIQUE KEY `uq_listing_reserved_order` (`reserved_order_id`),
  ADD INDEX `idx_listing_marketplace_status` (`status`,`expires_at`),
  ADD CONSTRAINT `fk_listing_reserved_order` FOREIGN KEY (`reserved_order_id`)
    REFERENCES `resale_orders`(`id`) ON DELETE SET NULL;

ALTER TABLE `rtts` MODIFY COLUMN `status` ENUM(
  'PENDING_CHAIN','MINTED','LISTING_PENDING','LISTED','TRANSFER_PENDING','TRANSFERRED',
  'SOLD','ASSIGNED','CONVERTED_TO_TICKET','CANCELLED','FAILED'
) NOT NULL DEFAULT 'PENDING_CHAIN';

CREATE TABLE IF NOT EXISTS `resale_payment_attempts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `resale_order_id` VARCHAR(36) NOT NULL,
  `provider` ENUM('PAYOS') NOT NULL DEFAULT 'PAYOS',
  `provider_order_code` VARCHAR(100) NOT NULL,
  `provider_reference` VARCHAR(191) NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `status` ENUM('CREATED','PENDING','PAID','FAILED','EXPIRED','CANCELLED') NOT NULL DEFAULT 'CREATED',
  `checkout_url` TEXT NULL,
  `attempt_no` INT UNSIGNED NOT NULL DEFAULT 1,
  `last_error` VARCHAR(1000) NULL,
  `expires_at` DATETIME NULL,
  `completed_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_resale_attempt_provider_order` (`provider`,`provider_order_code`),
  INDEX `idx_resale_attempt_order_status` (`resale_order_id`,`status`),
  FOREIGN KEY (`resale_order_id`) REFERENCES `resale_orders`(`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `resale_payments` (
  `id` VARCHAR(36) PRIMARY KEY,
  `resale_order_id` VARCHAR(36) NOT NULL,
  `payment_attempt_id` VARCHAR(36) NOT NULL,
  `provider` ENUM('PAYOS') NOT NULL DEFAULT 'PAYOS',
  `transaction_id` VARCHAR(191) NOT NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `status` ENUM('SUCCESS','REFUND_PENDING','REFUNDED','FAILED') NOT NULL DEFAULT 'SUCCESS',
  `paid_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_resale_provider_transaction` (`provider`,`transaction_id`),
  UNIQUE KEY `uq_resale_payment_order` (`resale_order_id`),
  FOREIGN KEY (`resale_order_id`) REFERENCES `resale_orders`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`payment_attempt_id`) REFERENCES `resale_payment_attempts`(`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `resale_webhook_receipts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `provider` ENUM('PAYOS') NOT NULL DEFAULT 'PAYOS',
  `idempotency_key` VARCHAR(191) NOT NULL,
  `provider_order_code` VARCHAR(100) NOT NULL,
  `transaction_id` VARCHAR(191) NOT NULL,
  `payload_hash` CHAR(64) NOT NULL,
  `status` ENUM('PROCESSING','PROCESSED','REJECTED') NOT NULL DEFAULT 'PROCESSING',
  `resale_payment_id` VARCHAR(36) NULL,
  `response_payload` JSON NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `processed_at` DATETIME NULL,
  UNIQUE KEY `uq_resale_webhook_idempotency` (`idempotency_key`),
  UNIQUE KEY `uq_resale_webhook_transaction` (`provider`,`transaction_id`),
  FOREIGN KEY (`resale_payment_id`) REFERENCES `resale_payments`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `resale_refunds` (
  `id` VARCHAR(36) PRIMARY KEY,
  `idempotency_key` VARCHAR(191) NOT NULL,
  `resale_order_id` VARCHAR(36) NOT NULL,
  `resale_payment_id` VARCHAR(36) NOT NULL,
  `amount` DECIMAL(15,2) NOT NULL,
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
  UNIQUE KEY `uq_resale_refund_idempotency` (`idempotency_key`),
  UNIQUE KEY `uq_resale_refund_provider_reference` (`provider_reference`),
  INDEX `idx_resale_refund_status` (`status`,`created_at`),
  FOREIGN KEY (`resale_order_id`) REFERENCES `resale_orders`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`resale_payment_id`) REFERENCES `resale_payments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_resale_refund_positive` CHECK (`amount` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `resale_payouts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `idempotency_key` VARCHAR(191) NOT NULL,
  `resale_order_id` VARCHAR(36) NOT NULL,
  `seller_user_id` VARCHAR(36) NOT NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `status` ENUM('DRAFT','APPROVED','PROCESSING','PAID','FAILED') NOT NULL DEFAULT 'DRAFT',
  `approved_by` VARCHAR(36) NULL,
  `provider_reference` VARCHAR(191) NULL,
  `payment_proof` TEXT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `approved_at` DATETIME NULL,
  `paid_at` DATETIME NULL,
  UNIQUE KEY `uq_resale_payout_idempotency` (`idempotency_key`),
  UNIQUE KEY `uq_resale_payout_order` (`resale_order_id`),
  UNIQUE KEY `uq_resale_payout_provider_reference` (`provider_reference`),
  INDEX `idx_resale_payout_seller_status` (`seller_user_id`,`status`,`created_at`),
  FOREIGN KEY (`resale_order_id`) REFERENCES `resale_orders`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`seller_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_resale_payout_positive` CHECK (`amount` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `ledger_transactions`
  MODIFY COLUMN `journal_type` ENUM(
    'CHARGE','REFUND','PAYOUT','ADJUSTMENT','RESALE_ESCROW',
    'RESALE_SETTLEMENT','RESALE_REFUND','SELLER_PAYOUT'
  ) NOT NULL;

ALTER TABLE `operational_issues`
  MODIFY COLUMN `issue_type` ENUM(
    'PAYMENT_MISMATCH','PROVIDER_TIMEOUT','LEDGER_IMBALANCE','FULFILLMENT_TIMEOUT',
    'REFUND_PENDING','OUTBOX_CHAIN_MISMATCH','CHAIN_TX_DROPPED','CHAIN_REORG',
    'CHAIN_CIRCUIT','RELAYER_LOW_BALANCE','RELEASE_MISMATCH','CHECKIN_CONFLICT',
    'RESALE_PAYMENT_MISMATCH','RESALE_CHAIN_TIMEOUT','RESALE_REFUND_PENDING',
    'RESALE_PAYOUT_PENDING'
  ) NOT NULL;
