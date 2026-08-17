# VIETTICKET CHAIN
## Blockchain-Based Smart Event Ticketing, Controlled Resale and Dynamic Access Platform

**Phiên bản kiến trúc:** 1.1 (Đã nâng cấp và tối ưu hóa toàn diện)  
**Ngày cập nhật:** 17/08/2026  
**Mục tiêu:** Đủ thực tế để làm portfolio/đồ án xuất sắc, hiệu năng cao, bảo mật chặt chẽ và tối ưu triển khai thực tế.

---

# 1. Tóm tắt dự án

VietTicket Chain là nền tảng bán, phân phối, chuyển nhượng và giao dịch vé sự kiện theo kiến trúc Hybrid Web2/Web3.

Dự án lấy các điểm mạnh trong mô hình ticketing của FIFA World Cup 2026 làm tham chiếu:

- Identity/Ticketing Account
- Nhiều sales phase
- Purchase limits/household
- Mobile ticket
- Ticket Transfer
- Guest / Attendee Assignment
- Official Resale Marketplace
- Resale fee & Royalties
- Resale price restrictions (Price Cap)
- Dynamic/mobile access credential
- High-speed Check-in

Sau đó mở rộng và tối ưu bằng các công nghệ:

- Blockchain (EVM / Hardhat / Avalanche Fuji)
- RTB (Right-to-Buy)
- RTT (Right-to-Ticket)
- Smart Contract (OpenZeppelin ERC-721, Price Cap, Marketplace Operator)
- Account Abstraction (Gasless Relayer Phase 1 -> ERC-4337 Phase 2)
- Dynamic QR (Asymmetric Signed Token + TOTP + Replay Protection)
- Offline-Resilient Gate Scanning (Local Gate Cache)
- Message Queue & Worker (BullMQ + Redis)
- Transactional Outbox Pattern (Đảm bảo đồng bộ On-chain & MySQL 100%)
- Multi-layer Anti-scalping & Fair Virtual Queue

Nguyên tắc cốt lõi:

> **MySQL** quản lý nghiệp vụ và dữ liệu giao dịch, **Redis** quản lý trạng thái tạm thời và hàng đợi tốc độ cao, **Blockchain** quản lý quyền sở hữu và các quy tắc tài sản tối thượng.

---

# 2. Mục tiêu nghiệp vụ

Dự án tập trung giải quyết triệt để 8 bài toán cốt lõi:

1. **Vé giả & gian lận sao chép:** Loại bỏ hoàn toàn nhờ Smart Contract và Dynamic QR có chữ ký số.
2. **Screenshot / Replay attack:** QR xoay vòng theo chu kỳ 15-30s và kiểm tra nonce một lần.
3. **Phe vé / Scalping:** Giới hạn theo căn cước/hộ gia đình, cooldown thời gian bán lại.
4. **Bot gom vé:** Virtual Queue fair-ordering, Captcha, Rate limiting, Token hóa luồng thanh toán.
5. **Thổi giá vé chợ đen:** Smart Contract ép giá trần (Price Cap) on-chain, frontend không thể bypass.
6. **Thất thoát doanh thu thứ cấp:** Tự động thu phí sàn (Marketplace fee) và chia sẻ doanh thu cho ban tổ chức (Organizer Royalty).
7. **Rào cản UX Web3:** Người dùng thanh toán VND, không cần ví MetaMask, không cần mua coin trả phí gas.
8. **Minh bạch lịch sử vé:** Dễ dàng truy xuất nguồn gốc (provenance) và trạng thái vé trên blockchain explorer.

---

# 3. Mô hình tổng thể (Kiến trúc v1.1)

```text
                               USER / ORGANIZER / STAFF
                                         │
                                         ▼
                             ┌───────────────────────┐
                             │  React + TailwindCSS  │
                             │   Vite + TanStack     │
                             └───────────┬───────────┘
                                         │ HTTPS / REST / WSS
                                         ▼
                             ┌───────────────────────┐
                             │    Node.js/Express    │
                             │       Backend         │
                             └─────┬─────┬─────┬─────┘
                                   │     │     │
         ┌─────────────────────────┘     │     └────────────────────────┐
         │                               │                              │
         ▼                               ▼                              ▼
  ┌───────────────┐              ┌───────────────┐              ┌────────────────┐
  │     MySQL     │              │     Redis     │              │    BullMQ      │
  │ Operational   │              │  Queue / Lock │              │ Async Worker   │
  │ DB + Outbox   │              │  Cache / QR   │              │ Job Processor  │
  └───────┬───────┘              └───────┬───────┘              └───────┬────────┘
          │                              │                              │
          │                              │                              ▼
          │                              │                     ┌────────────────┐
          │                              │                     │ Blockchain     │
          │                              │                     │ Relayer / Gas  │
          │                              │                     └───────┬────────┘
          │                              │                             │
          └──────────────────────────────┼─────────────────────────────┘
                                         │
                                         ▼
                                ┌─────────────────┐
                                │ Smart Contracts │
                                ├─────────────────┤
                                │ TicketRight.sol │ (RTB/RTT)
                                │ Marketplace.sol │ (Escrow/PriceCap/Fees)
                                │ Registry.sol    │ (Checkin/Status)
                                └────────┬────────┘
                                         │
                                         ▼
                                     Blockchain
                             (Hardhat Local -> Fuji Testnet)
```

---

# 4. Nguyên tắc phân lớp dữ liệu

## 4.1 MySQL - Operational Database
Lưu trữ toàn bộ dữ liệu nghiệp vụ có tính toàn vẹn cao (ACID):
- `users`, `user_profiles`, `households`, `household_members`, `devices`, `wallets`
- `events`, `venues`, `sections`, `seats`, `ticket_categories`, `sales_phases`, `event_resale_policies`
- `orders`, `order_items`, `payments`, `webhook_logs`
- `rtbs`, `rtts`, `tickets`, `ticket_assignments`, `ticket_guests`
- `listings`, `transfers`, `resale_orders`
- `qr_sessions`, `checkins`, `outbox_events`, `audit_logs`, `blockchain_transactions`

## 4.2 Redis - High-Speed Temporary State & Queue
Xử lý các tác vụ yêu cầu độ trễ cực thấp (< 5ms):
- **Fair Virtual Queue:** `queue:event:{id}`, `queue:ticket:{userId}`
- **Atomic Seat Lock:** `seat:{eventId}:{seatId}` với Token UUID & Lua script an toàn
- **Dynamic QR Caching & Nonce:** `qr:nonce:{ticketId}` với TTL 30s
- **Rate Limiting & Anti-bot:** `ratelimit:{ip}`, `user:cooldown:{userId}`
- **BullMQ Broker:** Quản lý hàng đợi giao dịch blockchain và gửi email/thông báo

## 4.3 Blockchain - Ownership & Critical Rules Execution
Thực thi các luật không thể bị can thiệp bởi Web2:
- Quyền sở hữu RTB / RTT (ERC-721 tokenized rights)
- Chuyển nhượng (Transfer) và Giao dịch bán lại (Resale)
- Ép giá trần (Price Cap Validator)
- Tự động khấu trừ phí sàn và bản quyền (Platform Fee & Organizer Royalty)
- Lịch sử thay đổi quyền sở hữu (Provenance / Audit trail)

> ❌ **Tuyệt đối không lưu on-chain:** Họ tên, CCCD, Email, SĐT, Password, Mã OTP, Token QR động.

---

# 5. Mô hình tài sản vé (3 Tầng)

```text
                    PRIMARY DISTRIBUTION (Primary Sale)
                                   │
                                   ▼
                            ┌─────────────┐
                            │     RTB     │
                            │ Right-to-Buy│ (ERC-721 / Mapped Token)
                            └──────┬──────┘
                                   │
                         Secondary Resale Window 1
                                   │
                        Conversion Window (Event Set)
                                   │
                                   ▼
                            ┌─────────────┐
                            │     RTT     │
                            │Right-to-Ticket (ERC-721 / Mapped Token)
                            └──────┬──────┘
                                   │
                         Secondary Resale Window 2
                                   │
                         Attendee Assignment (Web2 Bound)
                                   │
                                   ▼
                          ┌──────────────────┐
                          │   FINAL TICKET   │
                          │Dynamic Credential│
                          └────────┬─────────┘
                                   │
                          Dynamic QR (Signed TOTP)
                                   │
                                   ▼
                              CHECK-IN
                                   │
                                 USED
```

---

# 6. RTB - Right-to-Buy

- **Bản chất:** Tài sản số xác nhận quyền mua vé của một sự kiện/hạng vé trước khi sự kiện chốt vị trí ghế chính xác hoặc trước ngày phân bổ.
- **Trạng thái RTB:**
  `DRAFT` $\rightarrow$ `MINTED` $\rightarrow$ `LISTED` $\rightarrow$ `SOLD` $\rightarrow$ `TRANSFERRED` $\rightarrow$ `CONVERSION_ELIGIBLE` $\rightarrow$ `BURNED` $\rightarrow$ `EXPIRED`

---

# 7. RTT - Right-to-Ticket

- **Bản chất:** Sau khi mở đợt đổi vé (Conversion Window), RTB bị **Burn** trên Smart Contract và **Mint** ra RTT gắn với trận đấu/hạng vé cụ thể.
- **Trạng thái RTT:**
  `MINTED` $\rightarrow$ `LISTED` $\rightarrow$ `SOLD` $\rightarrow$ `TRANSFERRED` $\rightarrow$ `ASSIGNED` $\rightarrow$ `CONVERTED_TO_TICKET` $\rightarrow$ `CANCELLED`

---

# 8. Final Ticket & Dynamic Access Credential

- **Bản chất:** Sau khi chủ sở hữu RTT hoàn tất định danh người tham dự (Attendee Assignment), hệ thống sinh ra **Final Ticket**.
- **Final Ticket** là vé điện tử dùng để vào cổng, chứa:
  - `ticket_id`, `rtt_id`, `event_id`, `seat_id`
  - `owner_user_id`, `attendee_user_id`, `attendee_name`, `attendee_id_card`
  - `ticket_hash` (Chuỗi mã hóa xác minh tính toàn vẹn)
  - `status`: `ISSUED` | `ACTIVE` | `REVOKED` | `USED`

---

# 9. Dynamic QR & Offline-Resilient Gate Check-in

## 9.1 Cơ chế Dynamic QR có chữ ký số
QR không phải chuỗi tĩnh, mà xoay vòng mỗi 15-30 giây:
- Payload QR gồm:
  ```json
  {
    "ticketId": "TCK-882190",
    "slot": 177132960,
    "nonce": "e4f8a1...b2",
    "signature": "3045022100...9a"
  }
  ```
- **Chữ ký số (HMAC-SHA256 hoặc Asymmetric ECDSA):** Server ký bằng Private Key. Staff Scanner có thể kiểm tra tính hợp lệ bằng Public Key mà không sợ bị làm giả mã.

## 9.2 Offline-Resilient Gate Scanning (Cổng quét vé khi mất mạng)
Để xử lý tình huống nghẽn mạng tại sân vận động:
1. **Pre-caching:** Trước giờ mở cổng 2 tiếng, thiết bị Scanner của Staff tải bản Snapshot danh sách vé hợp lệ của Gate về Local SQLite / IndexedDB.
2. **Offline Verification:** Scanner tự xác thực Signature + TOTP Slot cục bộ trong < 100ms.
3. **Local Lock & Sync:** Đánh dấu vé là `LOCAL_USED` ngay trong bộ nhớ máy quét để chống quét đúp tại cùng gate, sau đó đẩy queue sync về Server ngay khi có mạng.

---

# 10. Marketplace Operator Escrow Pattern (Thanh toán VND an toàn)

Để hỗ trợ thanh toán VND thông qua ngân hàng/cổng thanh toán mà vẫn đảm bảo tính an toàn của Smart Contract:

```text
Seller                          Backend Relayer                     Smart Contract
  │                                   │                                    │
  ├────── 1. List RTT ───────────────>│                                    │
  │       (Approve & Lock)            ├───── 2. lockAssetForResale() ─────>│
  │                                   │                                    │
Buyer                                 │                                    │
  │                                   │                                    │
  ├────── 3. Mua vé (VND) ───────────>│                                    │
  │       (VNPay / MoMo / Mock)       │                                    │
  │                                   ├─ 4. Verify Payment OK              │
  │                                   ├─ 5. executeResaleTransfer() ──────>│
  │                                   │    (Transfer NFT to Buyer)         │
  │                                   │<── 6. Event ResaleExecuted ────────┤
  │                                   │                                    │
  │<───── 7. Nhận vé mới ─────────────┤                                    │
  │                                   ├─ 8. Cộng tiền VND cho Seller ─────>│ Seller
```

---

# 11. Transactional Outbox Pattern & BullMQ Queue

Giải quyết triệt để bài toán lệch dữ liệu giữa MySQL và Blockchain:

```text
1. API Request (Primary Buy / Resale)
       │
       ▼
2. MySQL ACID Transaction (BEGIN)
       ├── Ghi nhận Order (PAID)
       ├── Trừ hạn mức mua
       ├── Ghi bản ghi vào bảng outbox_events (PENDING)
       └── COMMIT
       │
       ▼
3. Enqueue Job vào Redis BullMQ (blockchain-queue)
       │
       ▼
4. Blockchain Worker
       ├── Đọc job từ BullMQ
       ├── Ký và gửi transaction lên Blockchain (ethers.js Relayer)
       ├── Chờ transaction confirmed (Receipt status = 1)
       ├── Cập nhật MySQL: rtb/rtt status = MINTED, outbox_events = PROCESSED
       └── Nếu lỗi: Retry với exponential backoff / Alert Dead-Letter Queue
```

---

# 12. Account Abstraction Strategy

Áp dụng chiến lược 2 giai đoạn:

## Giai đoạn 1 (MVP - Web3 Abstraction Lite)
- Hệ thống tự tạo cặp khóa (Keypair) cho User khi đăng ký, Private Key được mã hóa AES-256-GCM với Key Management Service (KMS) master key.
- Toàn bộ phí gas do **Platform Relayer Wallet** chi trả.
- Người dùng tương tác như một ứng dụng Web2 100%.

## Giai đoạn 2 (Advanced Scope - Full ERC-4337)
- Chuyển sang Smart Contract Accounts (ERC-4337).
- Hỗ trợ Social Login (Google, Apple ID) thông qua Biconomy / ZeroDev SDK.
- Paymaster Contract tự động thanh toán gas on-chain.

---

# 13. Smart Contract Architecture

Hệ thống gồm 3 smart contract chính và các module hỗ trợ:

```text
contracts/
├── TicketRight.sol         (ERC-721 Token đại diện RTB & RTT, quản lý lifecycle mint/burn/convert)
├── TicketMarketplace.sol   (Thị trường thứ cấp, ép Price Cap, kiểm soát Operator Escrow, tính phí sàn)
├── TicketRegistry.sol      (Lưu hash trạng thái vé cuối, xác thực check-in, đánh dấu Used on-chain)
└── interfaces/
    ├── ITicketRight.sol
    ├── ITicketMarketplace.sol
    └── ITicketRegistry.sol
```

### Các Invariant cốt lõi của Smart Contract:
1. Giá niêm yết $P_{resale} \le P_{original} \times \text{maxMultiplier}$ (Bảo vệ bởi `PriceCapValidator`).
2. Một RTB đã chuyển đổi (Converted) thì bị `_burn()`, không bao giờ giao dịch lại được.
3. Một vé đã đánh dấu `USED` trên `TicketRegistry` thì không thể đưa lên Marketplace.
4. Chỉ có `MARKETPLACE_OPERATOR_ROLE` hoặc chủ sở hữu hợp lệ mới được kích hoạt giao dịch.

---

# 14. Database Schema Hoàn Chỉnh (MySQL 8.0)

## 14.1 Nhóm Identity & Wallets
* **`users`:** `id`, `email`, `password_hash`, `full_name`, `phone`, `role` (ADMIN, ORGANIZER, STAFF, CUSTOMER), `status`, `email_verified`, `phone_verified`, `created_at`, `updated_at`.
* **`wallets`:** `id`, `user_id`, `address`, `wallet_type` (CUSTODIAL, SMART_ACCOUNT, EXTERNAL), `encrypted_private_key`, `is_smart_account`, `created_at`.
* **`households`:** `id`, `name`, `head_user_id`, `address_line`, `city`, `created_at`.
* **`household_members`:** `id`, `household_id`, `user_id`, `id_card_number`, `relationship`, `verified_at`.

## 14.2 Nhóm Sự Kiện & Sơ Đồ Chỗ
* **`events`:** `id`, `organizer_id`, `venue_id`, `name`, `slug`, `description`, `banner_url`, `start_at`, `end_at`, `sales_status`, `event_status`, `created_at`.
* **`event_resale_policies`:** `id`, `event_id`, `resale_enabled`, `max_price_multiplier`, `platform_fee_percent`, `organizer_royalty_percent`, `max_resale_count`, `cooldown_hours`.
* **`sales_phases`:** `id`, `event_id`, `name`, `phase_type` (PRESALE, GENERAL, LAST_MINUTE), `starts_at`, `ends_at`, `allocation_type`, `status`.
* **`ticket_categories`:** `id`, `event_id`, `name`, `base_price`, `total_inventory`, `available_inventory`, `max_per_order`, `max_per_user`.
* **`venues` / `sections` / `seats`:** Quản lý sơ đồ vị trí, số ghế, hàng ghế.

## 14.3 Nhóm Đơn Hàng & Thanh Toán (E-Commerce)
* **`orders`:** `id`, `order_code`, `user_id`, `event_id`, `total_amount`, `discount_amount`, `final_amount`, `status` (PENDING, PAID, CANCELLED, REFUNDED, FAILED), `expires_at`, `created_at`.
* **`order_items`:** `id`, `order_id`, `category_id`, `seat_id`, `unit_price`, `quantity`, `subtotal`.
* **`payments`:** `id`, `order_id`, `payment_method` (VNPAY, MOMO, MOCK_BANK), `transaction_id`, `amount`, `currency`, `status` (PENDING, SUCCESS, FAILED), `raw_response`, `created_at`.
* **`webhook_logs`:** `id`, `gateway`, `event_type`, `payload`, `processed`, `idempotency_key`, `created_at`.

## 14.4 Nhóm Tài Sản Vé (RTB, RTT, Ticket)
* **`rtbs`:** `id`, `order_id`, `event_id`, `category_id`, `token_id`, `owner_wallet`, `original_price`, `status`, `mint_tx_hash`, `issued_at`, `expires_at`.
* **`rtts`:** `id`, `rtb_id`, `event_id`, `category_id`, `seat_id`, `token_id`, `owner_wallet`, `status`, `mint_tx_hash`, `converted_at`.
* **`tickets`:** `id`, `ticket_code`, `rtt_id`, `event_id`, `seat_id`, `owner_user_id`, `attendee_user_id`, `attendee_name`, `attendee_id_card`, `ticket_hash`, `status`, `issued_at`, `used_at`.

## 14.5 Nhóm Marketplace & Check-in
* **`listings`:** `id`, `asset_type` (RTB, RTT), `asset_id`, `token_id`, `seller_user_id`, `event_id`, `original_price`, `listing_price`, `fee_amount`, `status`, `created_at`.
* **`transfers`:** `id`, `asset_type`, `asset_id`, `from_user_id`, `to_user_id`, `tx_hash`, `created_at`.
* **`qr_sessions`:** `id`, `ticket_id`, `session_token_hash`, `nonce`, `issued_at`, `expires_at`, `device_id`, `status`.
* **`checkins`:** `id`, `ticket_id`, `event_id`, `gate_id`, `staff_id`, `is_offline_sync`, `result` (SUCCESS, REJECTED), `reason`, `scanned_at`.

## 14.6 Nhóm Bất Đồng Bộ & Security
* **`outbox_events`:** `id`, `aggregate_type`, `aggregate_id`, `event_type`, `payload`, `status` (PENDING, PROCESSING, PROCESSED, FAILED), `retry_count`, `created_at`, `updated_at`.
* **`blockchain_transactions`:** `id`, `tx_hash`, `action_type`, `entity_type`, `entity_id`, `chain_id`, `status`, `gas_used`, `created_at`, `confirmed_at`.
* **`audit_logs`:** `id`, `user_id`, `action`, `ip_address`, `user_agent`, `details`, `created_at`.

---

# 15. Stack Công Nghệ Chính Thức

| Tầng | Công nghệ | Chi tiết & Thư viện |
|---|---|---|
| **Frontend** | React 18 + Vite | TailwindCSS, Lucide Icons, TanStack Query, React Hook Form, Zod, QRCode.react |
| **Backend** | Node.js (v20+) | Express.js, TypeScript/ESM, MySQL2, Redis (ioredis), BullMQ, Zod, Helmet, Argon2 |
| **Database** | MySQL 8.0 | ACID Transactions, InnoDB, Outbox Events |
| **Cache & Queue** | Redis 7.0 | In-memory key-value, Lua Scripts, Pub/Sub, BullMQ backend |
| **Blockchain Engine** | Hardhat / EVM | Solidity 0.8.24, OpenZeppelin Contracts v5, ethers.js v6 |
| **Target Networks** | Local -> Fuji Testnet | Hardhat Node (Local) $\rightarrow$ Avalanche Fuji / Polygon Amoy |
| **DevOps & Containers** | Docker & Compose | Multi-container setup (`frontend`, `backend`, `mysql`, `redis`, `hardhat`) |

---

# 16. Cấu Trúc Thư Mục Toàn Dự Án

```text
vietticket-chain/
├── frontend/                     # React Vite Single Page App
│   ├── src/
│   │   ├── app/                  # App setup, router, providers
│   │   ├── components/           # UI Components (Button, Modal, Navbar, TicketCard)
│   │   ├── features/             # Business features: auth, events, ticketing, marketplace, checkin
│   │   ├── pages/                # Page views (Home, EventDetail, MyTickets, Resale, Scan)
│   │   ├── services/             # Axios API client services
│   │   ├── hooks/                # Custom React hooks (useAuth, useTicket, useQR)
│   │   ├── stores/               # State management
│   │   └── utils/                # Formatters, constants
│   ├── index.html
│   ├── package.json
│   ├── tailwind.config.js
│   ├── vite.config.js
│   └── Dockerfile
│
├── backend/                      # Node.js REST API & Blockchain Relayer
│   ├── src/
│   │   ├── config/               # Environment & DB configs
│   │   ├── controllers/          # API Controllers
│   │   ├── services/             # Business Logic & Workflows
│   │   ├── repositories/         # Database Access Layer (MySQL)
│   │   ├── models/               # Types & Schemas
│   │   ├── routes/               # Express Route Definitions
│   │   ├── middlewares/          # Auth JWT, RBAC, Validation, Rate Limiter
│   │   ├── blockchain/           # ethers.js wrappers, ABI, Relayer service
│   │   ├── queue/                # BullMQ Workers & Job Processors
│   │   ├── qr/                   # Dynamic QR generator & signature verifier
│   │   ├── security/             # Redis Lua Scripts, Anti-bot helpers
│   │   └── app.js                # App entry
│   ├── package.json
│   └── Dockerfile
│
├── contracts/                    # Hardhat Smart Contract Project
│   ├── contracts/
│   │   ├── TicketRight.sol       # RTB & RTT ERC-721 token
│   │   ├── TicketMarketplace.sol # Resale & Escrow & PriceCap
│   │   ├── TicketRegistry.sol    # Gate verification on-chain
│   │   └── interfaces/
│   ├── scripts/
│   │   └── deploy.js             # Deployment & Seeding script
│   ├── test/
│   │   └── TicketSystem.test.js  # Smart contract unit tests
│   ├── hardhat.config.js
│   └── package.json
│
├── database/                     # MySQL Migrations & Initial Seeds
│   ├── migrations/
│   │   └── 001_initial_schema.sql
│   └── seeds/
│       └── 001_initial_mock_data.sql
│
├── docker-compose.yml            # Docker orchestration
├── .env.example                  # Environment template
└── README.md                     # Documentation & Run Guide
```

---

# 17. 10 Bất Biến Kiểm Thử Bắt Buộc (Critical Invariants)

1. **Tính duy nhất của quyền sở hữu:** Một RTB / RTT tại một thời điểm chỉ có duy nhất 1 owner ví.
2. **Nguyên tắc một chiều của RTB:** RTB đã chuyển đổi thành RTT thì vĩnh viễn bị Burn, không thể niêm yết hay chuyển nhượng.
3. **Thực thi giá trần On-chain:** Không một giao dịch Marketplace nào có giá vượt quá `original_price * max_multiplier`.
4. **Vé đã dùng là bất khả xâm phạm:** Ticket có trạng thái `USED` không bao giờ được niêm yết bán lại hay quét lại lần thứ 2.
5. **Chống Replay QR:** Mỗi mã QR chỉ có hiệu lực trong đúng 1 slot thời gian (15-30s) và chỉ được quét 1 lần duy nhất với `nonce`.
6. **Nguyên tử hóa giữ chỗ (Seat Lock):** Hai user bấm giữ cùng một ghế tại cùng mili-giây thì chỉ duy nhất 1 người thành công (Redis Lua Atomic).
7. **Bảo toàn giao dịch bất đồng bộ:** Không một đơn hàng `PAID` nào bị mất token on-chain (Bảo vệ bởi Outbox Pattern & BullMQ Retry).
8. **Định danh người tham dự bắt buộc:** Không thể sinh Dynamic QR nếu RTT chưa được chỉ định thông tin người tham dự (Attendee Assignment).
9. **Phân quyền chặt chẽ:** Staff Scanner chỉ có quyền `verify` và `markUsed`, không có quyền can thiệp giá vé hay rút tiền phí sàn.
10. **Bảo mật danh tính (Privacy):** Tuyệt đối không để rò rỉ PII (Tên, Email, CCCD) lên Blockchain.
