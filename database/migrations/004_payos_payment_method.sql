-- 004_payos_payment_method.sql: Add PAYOS to payments.payment_method ENUM

ALTER TABLE `payments`
MODIFY COLUMN `payment_method` ENUM('MOCK_BANK', 'VNPAY', 'MOMO', 'VIETQR', 'PAYOS', 'CRYPTO') NOT NULL DEFAULT 'PAYOS';
