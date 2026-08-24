# M4 engineering evidence — 25/08/2026

## Phạm vi đã xác minh tự động

- Canonical JSON/Ed25519: catalog scope/tamper, receipt QR hash, validity window,
  future clock và sequence.
- API/schema: provision, revoke, assignments, exact device, full catalog envelope,
  signed receipt và Prometheus metrics.
- MySQL 8 integration: provision/revoke, online two-gate concurrency, offline
  two-gate conflict, idempotent replay, invalid device signature retained và
  claimed-attempt failure không bị kẹt `PROCESSING`.
- Frontend: private Ed25519 key non-extractable, AES-GCM encrypted IndexedDB queue
  và used-set; không lưu offline security state trong localStorage.
- Migration `010` chạy qua migration history và schema verifier M1–M4.

## Kết luận

Kết quả local release gate:

- Backend: 97 pass, 4 integration skip trong suite mặc định; suite M2/M3/M4 trên
  MySQL sạch: 1 + 2 + 1 pass.
- Frontend production build: 1.628 modules.
- Smart contract regression: 20 pass.
- Migration: 10 migration/19 bảng M1–M4, apply lần hai không chạy lặp.
- Docker: backend/frontend build; MySQL/Redis/API/frontend healthy; `/health`,
  `/ready`, `/metrics` và frontend HTTP 200.
- Production dependency audit ở ngưỡng high: 0 high/critical; gitleaks v8.30.0:
  no leaks. Hai advisory production `react-router` mức moderate còn được theo dõi
  trong `docs/M3_REMAINING_GATES.md`.

Engineering acceptance: **PASS local**; GitHub Pilot CI phải xanh trên đúng release
commit để thành **PASS release**. Physical-device acceptance: **NOT RUN** cho tới khi checklist
trong `docs/M4_CHECKIN_RUNBOOK.md` có evidence thực tế.

M4 engineering PASS cho phép chuẩn bị M5; không cho phép tiền thật/mainnet/R0 nếu
physical-device gate, các gate M3 còn mở và các milestone thương mại còn lại chưa
được đóng.
