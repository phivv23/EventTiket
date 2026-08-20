# M1 — Release pipeline, auth và payment security

## Phạm vi đã triển khai

- Secure mode (`pilot|production`) chỉ cho PayOS; VietQR, VNPay và generic
  webhook trả `PROVIDER_DISABLED`. Mock chỉ còn ở development.
- PayOS webhook bắt buộc raw body, chờ kết quả xác minh chữ ký của SDK, kiểm tra
  order code, reference, amount, currency và trạng thái trước khi ghi dữ liệu.
- `webhook_receipts` và `payment_attempts` lưu hash/idempotency; không lưu raw
  payload nhạy cảm và không tự sinh transaction ID trong secure mode.
- Người dùng mới luôn là `CUSTOMER/PENDING_VERIFICATION`; email/reset token chỉ
  lưu SHA-256, dùng một lần và có hạn. Reset mật khẩu thu hồi toàn bộ refresh
  sessions; admin đổi role được ghi audit.
- Access/refresh secret và PII/credential key bắt buộc độc lập. Các request auth
  bị giới hạn theo IP + hash tài khoản trên Redis.
- `/metrics` và `/health/deep` cần observability bearer token; lỗi deep health
  không trả thông tin kết nối nội bộ.
- Migration runner có MySQL advisory lock, checksum, history và baseline cho
  schema 001–006; migration 007 thêm năm bảng M1.
- CI thực hiện clean install theo từng package, syntax check, tests/build,
  migration replay test, production audit, Gitleaks và Docker smoke test.

## Gate đã xác minh cục bộ ngày 21/08/2026

| Gate | Kết quả |
| --- | --- |
| Checkout sạch Linux | Pass |
| Backend tests | 33 pass |
| Smart-contract invariants | 11 pass |
| Frontend production build | 1.627 modules, pass |
| 100 webhook giống nhau | 1 payment, 1 outbox |
| Migration chạy lại | 7 history rows, 5 M1 tables, pass |
| Pilot Docker smoke | API/frontend/MySQL/Redis healthy |
| Production dependency audit | Không có high/critical |
| Secret scan | Không phát hiện secret |

## Gate bên ngoài còn phải xác nhận

- GitHub Actions phải chạy xanh trên commit phát hành và `main` phải bật required
  checks/khóa force-push.
- Phải dùng credential PayOS sandbox và SMTP thật để chạy payment, signed webhook,
  email verification và password reset end-to-end.
- Các acceptance gate của M2 trở đi, backup/restore và thiết bị check-in thật vẫn
  chặn việc thu tiền thương mại.
