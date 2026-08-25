# 🎟️ VIETTICKET CHAIN (Pilot Hardening)
### Blockchain-Based Smart Event Ticketing, Controlled Resale, Dynamic QR Access, and High-Demand Queue Platform

[![Solidity](https://img.shields.io/badge/Solidity-0.8.24-363636?logo=solidity)](https://soliditylang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-v20+-green?logo=node.js)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-18-blue?logo=react)](https://react.dev/)
[![MySQL](https://img.shields.io/badge/MySQL-8.0-orange?logo=mysql)](https://mysql.com/)
[![Redis](https://img.shields.io/badge/Redis-7.0-red?logo=redis)](https://redis.io/)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker)](https://docker.com/)

---

## 📖 1. Giới thiệu dự án

**VietTicket Chain** là nền tảng phân phối, quản lý, chuyển nhượng và kiểm soát vé sự kiện quy mô lớn theo kiến trúc **Hybrid Web2/Web3**, lấy cảm hứng từ mô hình phân phối vé của **FIFA World Cup 2026**.

### Các Điểm Nhấn Công Nghệ Cốt Lõi:
1. **Mô hình tài sản 3 tầng:** `Primary Buy (RTB)` $\rightarrow$ `Conversion Window (RTT)` $\rightarrow$ `Attendee Assignment (Final Ticket)`.
2. **Khống chế giá trần thứ cấp (On-chain Price Cap):** Smart Contract tự động chặn mọi giao dịch bán lại vượt quá **110%** giá gốc.
3. **Cơ chế Operator Escrow:** Hỗ trợ người dùng thanh toán tiền đồng (VND) mà vẫn tự động kích hoạt chuyển giao quyền sở hữu NFT an toàn.
4. **Dynamic QR chữ ký số:** QR xoay vòng, chữ ký bất đối xứng và chống replay; luồng online/offline phải qua acceptance gate trước pilot.
5. **Thanh toán PayOS:** Pilot chỉ dùng thông tin xác thực sandbox và webhook đã xác minh; không xử lý tiền thật đại trà.
6. **Bảo mật dữ liệu cá nhân (AES-256-GCM Encryption):** Mã hóa CCCD/SĐT người tham dự ở tầng cơ sở dữ liệu và tự động mask khi hiển thị giao diện.
7. **Soát vé ngoại tuyến (Offline Gate Check-in & Sync):** Cho phép máy quét cổng tải trước danh mục vé hợp lệ, xác thực khi mất sóng mạng và tự động đồng bộ đối soát khi có mạng trở lại.
8. **Phòng chờ ảo & Hàng đợi FIFO (Virtual Waiting Room):** Điều tiết hàng nghìn người dùng truy cập mua vé đồng thời bằng Redis Sorted Sets và Token Bucket.
9. **Xuất vé điện tử PDF (Printable E-Ticket Boarding Pass):** Xuất vé điện tử chuẩn Concert/Match Pass với đầy đủ thông tin định danh và mã băm on-chain.
10. **Giám sát & Logging (Winston & Metrics):** Tự động phân cấp file log kết hợp endpoint `/metrics` và `/health`.

---

## 🏗️ 2. Cấu trúc thư mục toàn dự án

```text
EventTiket/
├── backend/                      # Node.js Express REST API & Blockchain Relayer Worker
│   ├── src/
│   │   ├── blockchain/           # Ethers.js Relayer (EIP-1559 Dynamic Gas) & Contract ABIs
│   │   ├── config/               # Database, Redis, Blockchain configs
│   │   ├── controllers/          # Auth, Events, Tickets, Marketplace, Checkin, Organizer, Payment, WaitingRoom
│   │   ├── middlewares/          # JWT Auth, RBAC, Rate Limiting, Error Handling
│   │   ├── qr/                   # Dynamic QR Generator & Cryptographic Verifier
│   │   ├── queue/                # BullMQ Worker (Transactional Outbox)
│   │   ├── routes/               # API Route Handlers
│   │   ├── security/             # AES-256-GCM Encryption & Redis Lua Scripts (Atomic Seat Locking)
│   │   ├── services/             # Business Logic, Email Service, Payment Service, Waiting Room
│   │   └── utils/                # Winston Structured Logger (Rotating Files)
│   ├── logs/                     # Auto-rotating logs (combined.log, error.log)
│   ├── Dockerfile                # Multi-stage production backend container
│   └── server.js
├── contracts/                    # Hardhat Solidity Smart Contracts (v0.8.24)
│   ├── contracts/
│   │   ├── TicketRight.sol       # ERC-721 RTB & RTT Token
│   │   ├── TicketMarketplace.sol # Secondary Resale & Price Cap & Operator Escrow
│   │   └── TicketRegistry.sol    # Gate Check-in Status On-Chain
│   └── scripts/
│       ├── deploy.js             # Local Deployment Script
│       ├── deploy_testnet.js     # Public Testnet Deployment Script (Fuji / Amoy / Sepolia)
│       └── inspect_onchain.js    # Live On-Chain Inspector
├── frontend/                     # React 18 + Vite + TailwindCSS Modern UI
│   ├── src/
│   │   ├── components/layout/    # Navbar (Demo Switcher), Footer
│   │   ├── pages/                # HomePage, EventDetail (VietQR), MyTickets (PDF Print), Marketplace, ScanCheckin (Offline), Dashboard, Profile, Login
│   │   ├── hooks/                # useAuth Context & State
│   │   └── services/             # Axios API Client
│   ├── Dockerfile                # Multi-stage production frontend container
│   └── vite.config.js
├── docker/
│   └── nginx/                    # Production Nginx reverse proxy config
├── database/                     # MySQL Migrations (001_initial_schema.sql) & Seeds
├── docker-compose.yml            # Local dev docker orchestration
├── docker-compose.prod.yml       # Production docker orchestration
├── VietTicket_Chain_Architecture_v1.0.md # Bản thiết kế kiến trúc kỹ thuật v1.1
└── README.md
```

---

## 📍 3. Địa chỉ Smart Contracts Prototype cục bộ (Chain ID: 31337)

Các địa chỉ dưới đây không được dùng cho pilot. M3 bắt buộc redeploy Fuji và dùng
manifest bất biến do script triển khai sinh ra.

| Smart Contract | Địa chỉ Contract Address | Chức năng On-Chain |
| :--- | :--- | :--- |
| **`TicketRight.sol`** | `0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9` | Quản lý token ERC-721 RTB & RTT, vòng đời Mint/Burn/Convert |
| **`TicketMarketplace.sol`** | `0x5FC8d32690cc91D4c39d9d3abcBD16989F875707` | Thị trường Resale thứ cấp, ép Price Cap $\le 110\%$, Operator Escrow |
| **`TicketRegistry.sol`** | `0xa513E6E4b8f2a923D98304ec87F64353C4D5C853` | Lưu mã băm vé cuối và đánh dấu vé đã qua cổng |

---

## 🚀 4. Hướng dẫn khởi chạy & Trải nghiệm

### 1. Khởi chạy các dịch vụ nền tảng (Docker)
```bash
docker-compose up -d
```

### 2. Khởi chạy Backend API, outbox và BullMQ worker
```bash
cd backend
npm run dev
npm run start:outbox
npm run start:worker
# Backend chạy tại: http://localhost:5000 (Health check: http://localhost:5000/health, Metrics: http://localhost:5000/metrics)
```

Worker cần manifest do `npm run deploy:local` sinh ra cùng
`DEPLOYMENT_MANIFEST_PATH`/`EXPECTED_RELEASE_ID`; API và outbox không nhận relayer
private key.

### 3. Khởi chạy Frontend React Web App
```bash
cd frontend
npm run dev
# Frontend chạy tại: http://localhost:3000
```

### 4. Kiểm tra dữ liệu On-Chain trực tiếp
```bash
cd contracts
npm run inspect
```

### 5. Triển khai Public Testnet (Avalanche Fuji / Polygon Amoy)
```bash
cd contracts
npm run deploy:fuji   # Deploy lên Avalanche Fuji Testnet
npm run deploy:amoy   # Deploy lên Polygon Amoy Testnet
```

---

## 🧪 5. Trạng thái kiểm thử và phát hành

> Dự án đang ở giai đoạn **pilot hardening**, chưa được tuyên bố
> production-ready. File Master E2E từng được mô tả không tồn tại trong repo và
> không được dùng làm bằng chứng phát hành.

CI kiểm tra backend security tests, frontend build, smart-contract tests,
dependency audit và cấu hình Docker. E2E sandbox, chaos, concurrency,
backup/restore và kiểm thử thiết bị tại cổng vẫn là acceptance gate bắt buộc.

```bash
npm ci --prefix backend
npm ci --prefix frontend
npm ci --prefix contracts
npm --prefix backend test
npm --prefix frontend run build
npm --prefix contracts run compile
npm --prefix contracts test
docker compose --env-file .env.pilot -f docker-compose.prod.yml config
```

M1 đã bổ sung PayOS-only, auth recovery và release pipeline. M2 bổ sung order
lifecycle có version/history, double-entry ledger bất biến, payment fulfillment,
refund/quarantine, cleanup inventory idempotent và reconciliation back-office.
M3 đã bổ sung Avalanche ADR, release manifest, worker-only signer, operation-key
mint, nonce/attempt/receipt lifecycle, replacement, circuit breaker và
dropped/reorg reconciliation. Release Fuji M3 `32c2a5ae...689388` đã được release
M5 `1877a499...45c885` thay thế do ABI marketplace mới. Canary Fuji mint → convert
→ operator list → sale đã pass. M4 engineering đã bổ sung scanner
Ed25519 provision/revoke, QR/catalog/receipt có scope, encrypted IndexedDB,
two-gate concurrency/conflict và metrics; diễn tập thiết bị thật vẫn `NOT RUN`.
M5 engineering đã bổ sung resale order, PayOS escrow, chain-confirm settlement,
compensation/refund, seller payout, reconciliation/metrics và back-office. PayOS
sandbox thật, KYC/thuế, managed signer rehearsal, audit ABI mới và M6–M7 vẫn là
điều kiện bắt buộc trước khi nhận tiền thật.

M6 engineering bổ sung W3C trace/correlation, JSON log có redaction, Prometheus
latency/saturation và commercial metrics, readiness theo migration, audit log bất
biến, image pin theo digest, Kubernetes blue-green contract, alert rules và restore
drill cô lập. Managed HA/PITR, private network, WAF/TLS, secret manager, managed
signer và alert delivery trên cloud thật vẫn là external gate, không được suy diễn
từ kết quả CI trong repo.

M7 repository engineering đã PASS security/JWT/admission hardening, toàn bộ
MySQL/Redis integration M2–M7, tranh chấp tồn kho cuối, bounded load, Redis
outage/recovery, restore drill, frontend build và 21 contract tests. Kết quả này
chỉ cho phép chuẩn bị M8 R0 rehearsal. PayOS sandbox thật, Fuji app E2E, hai thiết
bị gate, managed failover/PITR, alert delivery, target load 2x R1, independent
pentest và React Router advisory disposition vẫn `NOT_RUN/OPEN`; do đó app chưa
được phép nhận tiền thật, dùng mainnet hoặc vận hành event không có giám sát.

M8 repository engineering bổ sung stage R0/R1/R2 fail-closed, allowlist event,
feature opt-in độc lập, công tắc `LAUNCH_MUTATIONS_ENABLED`, bộ đánh giá
stop-the-line và manifest 15 launch gates đọc được bằng máy. Trạng thái thương mại
hiện vẫn là `NO_GO`: 11 gate PayOS/Fuji/thiết bị/incident/PITR/alert/capacity/
review/legal/Go-No-Go phải được chạy và ký trên hạ tầng, tài khoản và thiết bị thật.

Xem [Pilot runbook](docs/PILOT_RUNBOOK.md) và
[quy trình backup/restore](docs/BACKUP_RESTORE.md) trước khi triển khai. Chi tiết
nâng cấp cuối nằm tại [M7 runbook](docs/M7_RELEASE_RUNBOOK.md),
[M7 engineering evidence](docs/evidence/M7_ENGINEERING_EVIDENCE.md) và
[M7 external gates](docs/M7_EXTERNAL_GATES.md). Chi tiết các mốc trước
nằm tại [M1 release notes](docs/M1_RELEASE_NOTES.md) và
[M2 release notes](docs/M2_RELEASE_NOTES.md). Quy trình chain nằm tại
[M3 blockchain runbook](docs/M3_BLOCKCHAIN_RUNBOOK.md) và
[ADR Avalanche/custody](docs/adr/0001-avalanche-chain-and-custody.md). Bằng chứng
Fuji nằm tại [M3 Fuji release evidence](docs/evidence/M3_FUJI_RELEASE_32c2a5ae.md),
và phạm vi bàn giao tại [M3 → M4 handoff](docs/M3_TO_M4_HANDOFF.md). Các gate M3
còn mở được khóa tại [M3 remaining gates](docs/M3_REMAINING_GATES.md); quy trình
gate nằm tại [M4 check-in runbook](docs/M4_CHECKIN_RUNBOOK.md).
Luồng marketplace nằm tại [M5 runbook](docs/M5_MARKETPLACE_RUNBOOK.md) và
[M5 Fuji evidence](docs/evidence/M5_FUJI_MARKETPLACE_EVIDENCE.md).
Hạ tầng production nằm tại [M6 runbook](docs/M6_PRODUCTION_RUNBOOK.md),
[M6 specification](docs/M6_PRODUCTION_OBSERVABILITY_SPEC.md) và
[external gate register](docs/M6_EXTERNAL_GATES.md). Kết quả restore, rollback,
smoke và regression được ghi tại
[M6 engineering evidence](docs/evidence/M6_ENGINEERING_EVIDENCE.md).
Quy trình M8 nằm tại [M8 rehearsal runbook](docs/M8_REHEARSAL_RUNBOOK.md),
[M8 specification](docs/M8_REHEARSAL_SOFT_LAUNCH_SPEC.md) và
[M8 external gates](docs/M8_EXTERNAL_GATES.md); kết quả kiểm chứng repo nằm tại
[M8 engineering evidence](docs/evidence/M8_ENGINEERING_EVIDENCE.md).
