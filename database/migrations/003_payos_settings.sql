-- 003_payos_settings.sql: Add PayOS credentials to organizer_settings

ALTER TABLE `organizer_settings`
ADD COLUMN `payos_client_id` VARCHAR(100) NULL AFTER `account_holder_name`,
ADD COLUMN `payos_api_key` VARCHAR(100) NULL AFTER `payos_client_id`,
ADD COLUMN `payos_checksum_key` VARCHAR(100) NULL AFTER `payos_api_key`;
