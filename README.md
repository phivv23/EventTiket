# 🎟️ VIETTICKET CHAIN (Production-Ready Architecture v1.4)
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
4. **Dynamic QR chữ ký số (Signed TOTP):** Mã QR xoay vòng 15 giây/lần với HMAC signature và chống Replay 1 lần.
5. **Cổng thanh toán VietQR Napas247 & VNPay:** Tự động sinh mã VietQR QuickLink MB Bank, kiểm soát IPN Webhook tự động đối soát và cấp phát RTB on-chain.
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

## 📍 3. Địa chỉ Smart Contracts Đã Triển Khai (Chain ID: 31337)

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

### 2. Khởi chạy Backend API & BullMQ Relayer
```bash
cd backend
npm run dev
# Backend chạy tại: http://localhost:5000 (Health check: http://localhost:5000/health, Metrics: http://localhost:5000/metrics)
```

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

## 🧪 5. Kết Quả Kiểm Thử Master E2E Suite (100% Passed)

Chạy lệnh kiểm thử toàn diện toàn bộ 4 phiên:
```bash
cd backend
node ../scratch/verify_all_sessions_master.js
```
Kết quả:
```text
================================================================================
    VIETTICKET CHAIN - MASTER END-TO-END PRODUCTION VERIFICATION (SESSIONS 1-4) 
================================================================================

 [1/7] Testing PII AES-256-GCM Encryption & Masking (Session 1)... -> PASS
 [2/7] Testing VietQR Dynamic Banking & Webhook IPN (Session 1)... -> PASS
 [3/7] Testing 3-Tier Lifecycle: RTB Burn -> RTT Mint -> Final Ticket... -> PASS
 [4/7] Testing Offline Gate Catalog & Batch Reconciliation (Session 2)... -> PASS
 [5/7] Testing Virtual Waiting Room FIFO Queue & Token Bucket (Session 3)... -> PASS
 [6/7] Testing EIP-1559 Dynamic Gas Estimator (Session 3)... -> PASS
 [7/7] Testing Email Notification & Winston Logging (Session 4)... -> PASS

================================================================================
  🏆 ALL SESSIONS (1, 2, 3, 4) VERIFIED & PRODUCTION READY 100%!               
================================================================================
```
