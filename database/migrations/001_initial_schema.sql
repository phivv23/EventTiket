-- =======================================================
-- VIETTICKET CHAIN - MYSQL INITIAL SCHEMA (v1.1)
-- =======================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS `vietticket_db` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `vietticket_db`;

-- 1. USERS
CREATE TABLE IF NOT EXISTS `users` (
  `id` VARCHAR(36) PRIMARY KEY,
  `email` VARCHAR(191) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(100) NOT NULL,
  `phone` VARCHAR(20) NULL,
  `role` ENUM('ADMIN', 'ORGANIZER', 'STAFF', 'CUSTOMER') NOT NULL DEFAULT 'CUSTOMER',
  `status` ENUM('ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION') NOT NULL DEFAULT 'ACTIVE',
  `email_verified` BOOLEAN DEFAULT FALSE,
  `phone_verified` BOOLEAN DEFAULT FALSE,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. WALLETS
CREATE TABLE IF NOT EXISTS `wallets` (
  `id` VARCHAR(36) PRIMARY KEY,
  `user_id` VARCHAR(36) NOT NULL,
  `address` VARCHAR(42) NOT NULL UNIQUE,
  `wallet_type` ENUM('CUSTODIAL', 'SMART_ACCOUNT', 'EXTERNAL') NOT NULL DEFAULT 'CUSTODIAL',
  `encrypted_private_key` TEXT NULL,
  `is_smart_account` BOOLEAN DEFAULT FALSE,
  `status` ENUM('ACTIVE', 'FROZEN') NOT NULL DEFAULT 'ACTIVE',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. HOUSEHOLDS
CREATE TABLE IF NOT EXISTS `households` (
  `id` VARCHAR(36) PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL,
  `head_user_id` VARCHAR(36) NOT NULL,
  `address_line` VARCHAR(255) NULL,
  `city` VARCHAR(100) NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`head_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. HOUSEHOLD_MEMBERS
CREATE TABLE IF NOT EXISTS `household_members` (
  `id` VARCHAR(36) PRIMARY KEY,
  `household_id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `id_card_number` VARCHAR(50) NULL,
  `relationship` VARCHAR(50) NULL,
  `verified_at` TIMESTAMP NULL,
  FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. VENUES, SECTIONS & SEATS
CREATE TABLE IF NOT EXISTS `venues` (
  `id` VARCHAR(36) PRIMARY KEY,
  `name` VARCHAR(150) NOT NULL,
  `location` VARCHAR(255) NOT NULL,
  `total_capacity` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sections` (
  `id` VARCHAR(36) PRIMARY KEY,
  `venue_id` VARCHAR(36) NOT NULL,
  `name` VARCHAR(50) NOT NULL,
  `capacity` INT NOT NULL DEFAULT 0,
  FOREIGN KEY (`venue_id`) REFERENCES `venues`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `seats` (
  `id` VARCHAR(36) PRIMARY KEY,
  `section_id` VARCHAR(36) NOT NULL,
  `row_label` VARCHAR(10) NOT NULL,
  `seat_number` VARCHAR(10) NOT NULL,
  `status` ENUM('AVAILABLE', 'LOCKED', 'RESERVED', 'SOLD', 'BLOCKED') NOT NULL DEFAULT 'AVAILABLE',
  UNIQUE KEY `uniq_seat` (`section_id`, `row_label`, `seat_number`),
  FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. EVENTS
CREATE TABLE IF NOT EXISTS `events` (
  `id` VARCHAR(36) PRIMARY KEY,
  `organizer_id` VARCHAR(36) NOT NULL,
  `venue_id` VARCHAR(36) NOT NULL,
  `name` VARCHAR(200) NOT NULL,
  `slug` VARCHAR(200) NOT NULL UNIQUE,
  `description` TEXT NULL,
  `banner_url` VARCHAR(255) NULL,
  `start_at` DATETIME NOT NULL,
  `end_at` DATETIME NOT NULL,
  `sales_status` ENUM('UPCOMING', 'PRESALE', 'GENERAL_SALE', 'SOLD_OUT', 'CLOSED') NOT NULL DEFAULT 'UPCOMING',
  `event_status` ENUM('SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'SCHEDULED',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`organizer_id`) REFERENCES `users`(`id`),
  FOREIGN KEY (`venue_id`) REFERENCES `venues`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. EVENT_RESALE_POLICIES
CREATE TABLE IF NOT EXISTS `event_resale_policies` (
  `id` VARCHAR(36) PRIMARY KEY,
  `event_id` VARCHAR(36) NOT NULL UNIQUE,
  `resale_enabled` BOOLEAN DEFAULT TRUE,
  `max_price_multiplier` DECIMAL(3,2) NOT NULL DEFAULT 1.10,
  `platform_fee_percent` DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  `organizer_royalty_percent` DECIMAL(5,2) NOT NULL DEFAULT 2.50,
  `max_resale_count` INT NOT NULL DEFAULT 2,
  `cooldown_hours` INT NOT NULL DEFAULT 24,
  `transfer_enabled` BOOLEAN DEFAULT TRUE,
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. TICKET_CATEGORIES & SALES_PHASES
CREATE TABLE IF NOT EXISTS `ticket_categories` (
  `id` VARCHAR(36) PRIMARY KEY,
  `event_id` VARCHAR(36) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `base_price` DECIMAL(15,2) NOT NULL,
  `total_inventory` INT NOT NULL,
  `available_inventory` INT NOT NULL,
  `max_per_order` INT NOT NULL DEFAULT 4,
  `max_per_user` INT NOT NULL DEFAULT 4,
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sales_phases` (
  `id` VARCHAR(36) PRIMARY KEY,
  `event_id` VARCHAR(36) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `phase_type` ENUM('PRESALE', 'RANDOM_DRAW', 'GENERAL', 'LAST_MINUTE') NOT NULL DEFAULT 'GENERAL',
  `starts_at` DATETIME NOT NULL,
  `ends_at` DATETIME NOT NULL,
  `allocation_type` ENUM('FIRST_COME', 'RANDOM', 'INVITATION') NOT NULL DEFAULT 'FIRST_COME',
  `status` ENUM('SCHEDULED', 'ACTIVE', 'PAUSED', 'ENDED') NOT NULL DEFAULT 'SCHEDULED',
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. ORDERS, ORDER_ITEMS & PAYMENTS
CREATE TABLE IF NOT EXISTS `orders` (
  `id` VARCHAR(36) PRIMARY KEY,
  `order_code` VARCHAR(32) NOT NULL UNIQUE,
  `user_id` VARCHAR(36) NOT NULL,
  `event_id` VARCHAR(36) NOT NULL,
  `total_amount` DECIMAL(15,2) NOT NULL,
  `discount_amount` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `final_amount` DECIMAL(15,2) NOT NULL,
  `status` ENUM('PENDING', 'PAID', 'CANCELLED', 'REFUNDED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  `expires_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `order_items` (
  `id` VARCHAR(36) PRIMARY KEY,
  `order_id` VARCHAR(36) NOT NULL,
  `category_id` VARCHAR(36) NOT NULL,
  `seat_id` VARCHAR(36) NULL,
  `unit_price` DECIMAL(15,2) NOT NULL,
  `quantity` INT NOT NULL DEFAULT 1,
  `subtotal` DECIMAL(15,2) NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`category_id`) REFERENCES `ticket_categories`(`id`),
  FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payments` (
  `id` VARCHAR(36) PRIMARY KEY,
  `order_id` VARCHAR(36) NOT NULL,
  `payment_method` ENUM('MOCK_BANK', 'VNPAY', 'MOMO', 'VIETQR', 'CRYPTO') NOT NULL DEFAULT 'VIETQR',
  `transaction_id` VARCHAR(100) NULL,
  `amount` DECIMAL(15,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'VND',
  `status` ENUM('PENDING', 'SUCCESS', 'FAILED') NOT NULL DEFAULT 'PENDING',
  `raw_response` TEXT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. RTBS, RTTS & FINAL TICKETS
CREATE TABLE IF NOT EXISTS `rtbs` (
  `id` VARCHAR(36) PRIMARY KEY,
  `order_id` VARCHAR(36) NOT NULL,
  `event_id` VARCHAR(36) NOT NULL,
  `category_id` VARCHAR(36) NOT NULL,
  `token_id` BIGINT UNSIGNED NULL,
  `owner_wallet` VARCHAR(42) NOT NULL,
  `original_price` DECIMAL(15,2) NOT NULL,
  `status` ENUM('DRAFT', 'MINTED', 'LISTED', 'TRANSFERRED', 'SOLD', 'CONVERSION_ELIGIBLE', 'BURNED', 'EXPIRED') NOT NULL DEFAULT 'DRAFT',
  `mint_tx_hash` VARCHAR(66) NULL,
  `issued_at` DATETIME NOT NULL,
  `expires_at` DATETIME NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`),
  FOREIGN KEY (`category_id`) REFERENCES `ticket_categories`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `rtts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `rtb_id` VARCHAR(36) NULL,
  `event_id` VARCHAR(36) NOT NULL,
  `category_id` VARCHAR(36) NOT NULL,
  `seat_id` VARCHAR(36) NULL,
  `token_id` BIGINT UNSIGNED NULL,
  `owner_wallet` VARCHAR(42) NOT NULL,
  `status` ENUM('MINTED', 'LISTED', 'TRANSFERRED', 'SOLD', 'ASSIGNED', 'CONVERTED_TO_TICKET', 'CANCELLED') NOT NULL DEFAULT 'MINTED',
  `mint_tx_hash` VARCHAR(66) NULL,
  `converted_at` DATETIME NULL,
  FOREIGN KEY (`rtb_id`) REFERENCES `rtbs`(`id`),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`),
  FOREIGN KEY (`category_id`) REFERENCES `ticket_categories`(`id`),
  FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tickets` (
  `id` VARCHAR(36) PRIMARY KEY,
  `ticket_code` VARCHAR(32) NOT NULL UNIQUE,
  `rtt_id` VARCHAR(36) NOT NULL,
  `event_id` VARCHAR(36) NOT NULL,
  `seat_id` VARCHAR(36) NULL,
  `owner_user_id` VARCHAR(36) NOT NULL,
  `attendee_user_id` VARCHAR(36) NULL,
  `attendee_name` VARCHAR(100) NULL,
  `attendee_id_card` VARCHAR(255) NULL,
  `ticket_hash` VARCHAR(66) NOT NULL,
  `status` ENUM('ISSUED', 'ACTIVE', 'REVOKED', 'USED') NOT NULL DEFAULT 'ISSUED',
  `issued_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `used_at` DATETIME NULL,
  FOREIGN KEY (`rtt_id`) REFERENCES `rtts`(`id`),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`),
  FOREIGN KEY (`seat_id`) REFERENCES `seats`(`id`),
  FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. MARKETPLACE LISTINGS & TRANSFERS
CREATE TABLE IF NOT EXISTS `listings` (
  `id` VARCHAR(36) PRIMARY KEY,
  `asset_type` ENUM('RTB', 'RTT') NOT NULL DEFAULT 'RTT',
  `asset_id` VARCHAR(36) NOT NULL,
  `token_id` BIGINT UNSIGNED NOT NULL,
  `seller_user_id` VARCHAR(36) NOT NULL,
  `event_id` VARCHAR(36) NOT NULL,
  `original_price` DECIMAL(15,2) NOT NULL,
  `listing_price` DECIMAL(15,2) NOT NULL,
  `fee_amount` DECIMAL(15,2) NOT NULL,
  `status` ENUM('ACTIVE', 'SOLD', 'CANCELLED', 'EXPIRED') NOT NULL DEFAULT 'ACTIVE',
  `expires_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`seller_user_id`) REFERENCES `users`(`id`),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `transfers` (
  `id` VARCHAR(36) PRIMARY KEY,
  `asset_type` ENUM('RTB', 'RTT') NOT NULL,
  `asset_id` VARCHAR(36) NOT NULL,
  `from_user_id` VARCHAR(36) NOT NULL,
  `to_user_id` VARCHAR(36) NOT NULL,
  `transfer_type` ENUM('P2P_GIFT', 'MARKETPLACE_SALE') NOT NULL DEFAULT 'P2P_GIFT',
  `fee_amount` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `tx_hash` VARCHAR(66) NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`from_user_id`) REFERENCES `users`(`id`),
  FOREIGN KEY (`to_user_id`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. QR_SESSIONS & CHECKINS
CREATE TABLE IF NOT EXISTS `qr_sessions` (
  `id` VARCHAR(36) PRIMARY KEY,
  `ticket_id` VARCHAR(36) NOT NULL,
  `session_token_hash` VARCHAR(66) NOT NULL,
  `nonce` VARCHAR(36) NOT NULL,
  `issued_at` DATETIME NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `device_id` VARCHAR(100) NULL,
  `status` ENUM('ACTIVE', 'CONSUMED', 'EXPIRED') NOT NULL DEFAULT 'ACTIVE',
  FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `checkins` (
  `id` VARCHAR(36) PRIMARY KEY,
  `ticket_id` VARCHAR(36) NOT NULL,
  `event_id` VARCHAR(36) NOT NULL,
  `gate_id` VARCHAR(50) NOT NULL,
  `staff_id` VARCHAR(36) NOT NULL,
  `is_offline_sync` BOOLEAN DEFAULT FALSE,
  `result` ENUM('SUCCESS', 'REJECTED') NOT NULL,
  `reason` VARCHAR(255) NULL,
  `scanned_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`),
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`),
  FOREIGN KEY (`staff_id`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. OUTBOX_EVENTS & BLOCKCHAIN TRANSACTIONS
CREATE TABLE IF NOT EXISTS `outbox_events` (
  `id` VARCHAR(36) PRIMARY KEY,
  `aggregate_type` VARCHAR(50) NOT NULL,
  `aggregate_id` VARCHAR(36) NOT NULL,
  `event_type` VARCHAR(50) NOT NULL,
  `payload` JSON NOT NULL,
  `status` ENUM('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  `retry_count` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `blockchain_transactions` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tx_hash` VARCHAR(66) NULL,
  `action_type` VARCHAR(50) NOT NULL,
  `entity_type` VARCHAR(50) NOT NULL,
  `entity_id` VARCHAR(36) NOT NULL,
  `chain_id` INT NOT NULL DEFAULT 31337,
  `status` ENUM('PENDING', 'SUBMITTED', 'CONFIRMED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  `gas_used` BIGINT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `confirmed_at` DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
