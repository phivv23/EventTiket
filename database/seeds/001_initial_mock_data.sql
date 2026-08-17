-- =======================================================
-- VIETTICKET CHAIN - INITIAL MOCK DATA SEEDS
-- =======================================================

USE `vietticket_db`;

-- 1. SEED USERS (Password for all: "Password123@")
-- hash: $2a$10$1TO4NOdtPZlcef4KdZ6mfOgQK.DfxcmlPyAvBeXkZYlYmnZ9iWvHa (valid bcrypt hash for Password123@)
INSERT INTO `users` (`id`, `email`, `password_hash`, `full_name`, `phone`, `role`, `status`, `email_verified`) VALUES
('usr-admin-01', 'admin@vietticket.vn', '$2a$10$1TO4NOdtPZlcef4KdZ6mfOgQK.DfxcmlPyAvBeXkZYlYmnZ9iWvHa', 'System Admin', '0901234567', 'ADMIN', 'ACTIVE', 1),
('usr-org-01', 'organizer@vff.org.vn', '$2a$10$1TO4NOdtPZlcef4KdZ6mfOgQK.DfxcmlPyAvBeXkZYlYmnZ9iWvHa', 'VFF Events Organizer', '0912345678', 'ORGANIZER', 'ACTIVE', 1),
('usr-staff-01', 'staff@my-dinh.vn', '$2a$10$1TO4NOdtPZlcef4KdZ6mfOgQK.DfxcmlPyAvBeXkZYlYmnZ9iWvHa', 'Gate Staff 01', '0923456789', 'STAFF', 'ACTIVE', 1),
('usr-cust-01', 'nguyen.an@gmail.com', '$2a$10$1TO4NOdtPZlcef4KdZ6mfOgQK.DfxcmlPyAvBeXkZYlYmnZ9iWvHa', 'Nguyễn Văn An', '0934567890', 'CUSTOMER', 'ACTIVE', 1),
('usr-cust-02', 'tran.binh@gmail.com', '$2a$10$1TO4NOdtPZlcef4KdZ6mfOgQK.DfxcmlPyAvBeXkZYlYmnZ9iWvHa', 'Trần Thị Bình', '0945678901', 'CUSTOMER', 'ACTIVE', 1);

-- 2. SEED WALLETS
INSERT INTO `wallets` (`id`, `user_id`, `address`, `wallet_type`, `is_smart_account`) VALUES
('wal-01', 'usr-admin-01', '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'CUSTODIAL', 0),
('wal-02', 'usr-org-01', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', 'CUSTODIAL', 0),
('wal-03', 'usr-cust-01', '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', 'CUSTODIAL', 1),
('wal-04', 'usr-cust-02', '0x90F79bf6EB2c4f870365E785982E1f101E93b906', 'CUSTODIAL', 1),
('wal-05', 'usr-staff-01', '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65', 'CUSTODIAL', 0);

-- 3. SEED VENUE, SECTIONS, SEATS
INSERT INTO `venues` (`id`, `name`, `location`, `total_capacity`) VALUES
('ven-01', 'Sân Vận Động Quốc Gia Mỹ Đình', 'Đường Lê Đức Thọ, Mỹ Đình, Nam Từ Liêm, Hà Nội', 40000);

INSERT INTO `sections` (`id`, `venue_id`, `name`, `capacity`) VALUES
('sec-A', 'ven-01', 'Khán đài A (VIP)', 5000),
('sec-B', 'ven-01', 'Khán đài B (Standard)', 10000);

INSERT INTO `seats` (`id`, `section_id`, `row_label`, `seat_number`, `status`) VALUES
('seat-A-01', 'sec-A', 'A', '01', 'AVAILABLE'),
('seat-A-02', 'sec-A', 'A', '02', 'AVAILABLE'),
('seat-A-03', 'sec-A', 'A', '03', 'AVAILABLE'),
('seat-B-01', 'sec-B', 'B', '01', 'AVAILABLE'),
('seat-B-02', 'sec-B', 'B', '02', 'AVAILABLE');

-- 4. SEED EVENT & POLICIES
INSERT INTO `events` (`id`, `organizer_id`, `venue_id`, `name`, `slug`, `description`, `banner_url`, `start_at`, `end_at`, `sales_status`, `event_status`) VALUES
('evt-01', 'usr-org-01', 'ven-01', 'Đại Nhạc Hội Âm Nhạc Việt Nam 2026', 'dai-nhac-hoi-am-nhac-viet-nam-2026', 'Đại hội âm nhạc hội tụ các nghệ sĩ hàng đầu với hệ thống vé thông minh bảo vệ bản quyền trên blockchain.', 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800', '2026-10-15 19:00:00', '2026-10-15 23:00:00', 'GENERAL_SALE', 'SCHEDULED'),
('evt-02', 'usr-org-01', 'ven-01', 'Vòng Loại World Cup 2026: Việt Nam vs Nhật Bản', 'vong-loai-world-cup-2026-viet-nam-vs-nhat-ban', 'Trận cầu đỉnh cao vòng loại World Cup 2026, áp dụng cơ chế Right-to-Buy (RTB) và Dynamic QR chống vé giả.', 'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=800', '2026-11-20 19:30:00', '2026-11-20 22:00:00', 'PRESALE', 'SCHEDULED');

INSERT INTO `event_resale_policies` (`id`, `event_id`, `resale_enabled`, `max_price_multiplier`, `platform_fee_percent`, `organizer_royalty_percent`, `max_resale_count`, `cooldown_hours`, `transfer_enabled`) VALUES
('pol-01', 'evt-01', 1, 1.10, 5.00, 2.50, 2, 24, 1),
('pol-02', 'evt-02', 1, 1.10, 5.00, 3.00, 1, 48, 1);

-- 5. SEED TICKET CATEGORIES
INSERT INTO `ticket_categories` (`id`, `event_id`, `name`, `base_price`, `total_inventory`, `available_inventory`, `max_per_order`, `max_per_user`) VALUES
('cat-01-vip', 'evt-01', 'Vé VIP Khán Đài A', 2000000.00, 500, 498, 2, 4),
('cat-01-std', 'evt-01', 'Vé Thường Khán Đài B', 800000.00, 2000, 1999, 4, 4),
('cat-02-vip', 'evt-02', 'Vé VIP Trận Đấu', 3000000.00, 1000, 1000, 2, 4);

-- 6. SEED SALES PHASES
INSERT INTO `sales_phases` (`id`, `event_id`, `name`, `phase_type`, `starts_at`, `ends_at`, `allocation_type`, `status`) VALUES
('sph-01', 'evt-01', 'General Sale', 'GENERAL', '2026-08-01 00:00:00', '2026-10-14 23:59:59', 'FIRST_COME', 'ACTIVE'),
('sph-02', 'evt-02', 'Presale RTB Phase', 'PRESALE', '2026-08-10 00:00:00', '2026-09-30 23:59:59', 'FIRST_COME', 'ACTIVE');

-- 7. SEED HOUSEHOLDS & MEMBERS
INSERT INTO `households` (`id`, `name`, `head_user_id`, `address_line`, `city`) VALUES
('hh-01', 'Hộ Gia Đình Nguyễn Văn An', 'usr-cust-01', 'Số 188 Đường Cầu Giấy, P. Dịch Vọng', 'Hà Nội');

INSERT INTO `household_members` (`id`, `household_id`, `user_id`, `id_card_number`, `relationship`, `verified_at`) VALUES
('hhm-01', 'hh-01', 'usr-cust-01', '001201009988', 'Chủ hộ', NOW()),
('hhm-02', 'hh-01', 'usr-cust-02', '001202008877', 'Vợ/Chồng', NOW());
