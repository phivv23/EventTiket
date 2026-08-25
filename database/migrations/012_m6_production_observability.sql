ALTER TABLE `audit_logs`
  ADD INDEX `idx_audit_request_time` (`request_id`, `created_at`);

DROP TRIGGER IF EXISTS `block_audit_logs_update`;
CREATE TRIGGER `block_audit_logs_update`
BEFORE UPDATE ON `audit_logs` FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs are immutable';
DROP TRIGGER IF EXISTS `block_audit_logs_delete`;
CREATE TRIGGER `block_audit_logs_delete`
BEFORE DELETE ON `audit_logs` FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs are immutable';
