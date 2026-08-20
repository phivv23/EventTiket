CREATE TABLE IF NOT EXISTS `payment_attempts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `order_id` VARCHAR(36) NOT NULL,
  `provider` ENUM('PAYOS') NOT NULL DEFAULT 'PAYOS',
  `provider_order_code` VARCHAR(100) NOT NULL,
  `provider_reference` VARCHAR(191) NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `status` ENUM('CREATED','PENDING','PAID','FAILED','EXPIRED','CANCELLED') NOT NULL DEFAULT 'CREATED',
  `checkout_url` TEXT NULL,
  `expires_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_payment_attempt_provider_order` (`provider`, `provider_order_code`),
  INDEX `idx_payment_attempt_order_status` (`order_id`, `status`),
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `webhook_receipts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `provider` ENUM('PAYOS') NOT NULL DEFAULT 'PAYOS',
  `idempotency_key` VARCHAR(191) NOT NULL,
  `provider_order_code` VARCHAR(100) NOT NULL,
  `transaction_id` VARCHAR(191) NOT NULL,
  `payload_hash` CHAR(64) NOT NULL,
  `status` ENUM('PROCESSING','PROCESSED','REJECTED') NOT NULL DEFAULT 'PROCESSING',
  `payment_id` VARCHAR(36) NULL,
  `response_payload` JSON NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `processed_at` DATETIME NULL,
  UNIQUE KEY `uq_webhook_receipt_idempotency` (`idempotency_key`),
  UNIQUE KEY `uq_webhook_receipt_transaction` (`provider`, `transaction_id`),
  FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `email_verification_tokens` (
  `id` VARCHAR(36) PRIMARY KEY,
  `user_id` VARCHAR(36) NOT NULL,
  `token_hash` CHAR(64) NOT NULL UNIQUE,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_email_verification_user` (`user_id`, `used_at`, `expires_at`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id` VARCHAR(36) PRIMARY KEY,
  `user_id` VARCHAR(36) NOT NULL,
  `token_hash` CHAR(64) NOT NULL UNIQUE,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_password_reset_user` (`user_id`, `used_at`, `expires_at`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` VARCHAR(36) PRIMARY KEY,
  `actor_user_id` VARCHAR(36) NULL,
  `action` VARCHAR(100) NOT NULL,
  `target_type` VARCHAR(50) NOT NULL,
  `target_id` VARCHAR(191) NOT NULL,
  `before_state` JSON NULL,
  `after_state` JSON NULL,
  `request_id` VARCHAR(100) NULL,
  `ip_address` VARCHAR(64) NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_audit_target_time` (`target_type`, `target_id`, `created_at`),
  INDEX `idx_audit_actor_time` (`actor_user_id`, `created_at`),
  FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
