# M2 — Payment ledger, order lifecycle và refund

## Phạm vi đã triển khai

- Order dùng state machine duy nhất: `PENDING_PAYMENT → PAID → FULFILLING →
  FULFILLED`; transition sai trả HTTP `409` và mọi thay đổi được ghi vào
  `order_status_history` với optimistic version.
- Webhook PayOS đã xác minh mới được ghi payment, bút toán charge và outbox mint.
  Vé không được đánh dấu `FULFILLED` trước khi toàn bộ RTB của order được worker
  xác nhận mint thành công.
- Double-entry ledger bất biến hỗ trợ charge, platform fee, organizer payable,
  refund và payout. Database trigger chặn sửa/xóa ledger đã post; journal không
  cân bằng bị từ chối trước khi ghi.
- Seat lock được gắn với checkout bằng hash của lock token. Cleanup dùng row lock,
  optimistic claim và `inventory_released_at` để hoàn ghế/inventory/RTB đúng một
  lần, kể cả khi nhiều worker cùng chạy.
- Refund M2 là full-order refund có `Idempotency-Key`, ownership/RBAC, provider
  reference và bút toán đảo. Trong khi chờ đối soát, RTB/RTT/ticket bị quarantine;
  khi hoàn tất, quyền được chuyển sang trạng thái hủy/revoke.
- Reconciliation chạy trong process/container riêng, tạo hàng đợi vận hành cho
  payment mismatch, ledger imbalance, fulfillment timeout, refund pending,
  outbox/chain mismatch và provider timeout. Admin xem hàng đợi trong dashboard.
- Migration 008 bổ sung lifecycle, ledger, refund, payout, operational issues và
  outbox event key. Migration runner chạy lại an toàn với checksum/history.

## Interface mới hoặc thay đổi

- `GET /api/payments/:orderId/status`: trả lifecycle và các mốc thời gian của
  order thuộc người dùng hiện tại.
- `POST /api/payments/orders/:orderId/refunds`: yêu cầu đăng nhập,
  `Idempotency-Key`, `amount` và `reason`; request lặp trả kết quả đã tạo.
- `POST /api/payments/refunds/:refundId/complete`: chỉ `ADMIN`, bắt buộc
  `providerReference` từ quy trình đối soát.
- `GET /api/organizer/operations/issues`: chỉ `ADMIN`, trả hàng đợi sai lệch M2.
- Secure mode bắt buộc `RECONCILIATION_INTERVAL_MS` và
  `PLATFORM_FEE_PERCENT`; phí phải nằm trong khoảng 0–100.

## Gate đã xác minh cục bộ ngày 25/08/2026

| Gate | Kết quả |
| --- | --- |
| Backend unit/static tests | 65 pass, 1 DB test được tách sang integration |
| MySQL 8.0.39 integration | Pass: success, webhook lặp, wrong amount, expired order, concurrent cleanup, refund lặp và refund complete |
| Migration chạy hai lần | 8 history rows, 11 bảng M1/M2, pass |
| Ledger imbalance query | 0 journal lệch trong integration flow |
| Frontend production build | 1.627 modules, pass |
| Contract invariants | 11 pass |
| Docker smoke | API, frontend, MySQL, Redis và reconciliation healthy |
| Production dependency audit | Không có high/critical; frontend còn 2 moderate cần major upgrade React Router |

## Gate bên ngoài còn phải xác nhận

- Chạy webhook ký thật, link thanh toán và refund/đối soát trên PayOS sandbox.
- Chạy một order thật xuyên suốt sandbox → testnet tới `FULFILLED`, gồm worker
  restart/RPC timeout; phần này thuộc thêm gate M3 về blockchain delivery.
- Diễn tập backup/restore, rollback và cảnh báo reconciliation trên môi trường R0.
- Chưa thu tiền thật, chưa payout organizer và chưa mở resale. Payout thực tế và
  escrow resale thuộc M5; bảng/ledger payout ở M2 chỉ là nền dữ liệu.

M2 đóng gate kỹ thuật cục bộ cho lifecycle và sổ cái, nhưng không làm hệ thống
production-ready nếu các gate M3–M7 và kiểm thử sandbox/thiết bị thật chưa hoàn tất.
