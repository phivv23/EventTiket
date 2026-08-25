# VietTicket Chain — Kế hoạch nâng cấp để vận hành thương mại

**Phiên bản:** 2.0

**Ngày lập:** 21/08/2026

**Baseline:** commit `dd62eb1fae6a59b5bccdcb5dbc91b377a7fbd836`

**Trạng thái:** beta kỹ thuật; chưa production-ready

## 1. Mục tiêu và giả định

Mục tiêu là đưa VietTicket Chain thành nền tảng có thể nhận thanh toán VND thật, phát hành và check-in vé nhất quán, đối soát/hoàn tiền được, đồng thời có khả năng phục hồi và tuân thủ trước khi mở bán.

Kế hoạch giả định:

- Thị trường đầu tiên là Việt Nam; PayOS là cổng thanh toán duy nhất.
- Đội triển khai 5–7 người: tech lead, 2 backend/blockchain, frontend, DevOps/SRE, QA automation và pháp lý/an ninh bán thời gian.
- Thời gian 12–16 tuần, chưa gồm thời gian chờ hồ sơ pháp lý hoặc audit bên thứ ba.
- Mọi tính năng chưa đạt gate bị khóa bằng feature flag phía server, không chỉ ẩn trên UI.

## 2. Mô hình phát hành

| Cấp | Phạm vi | Thanh toán | Blockchain | Resale | Offline |
| --- | --- | --- | --- | --- | --- |
| R0 — Pre-production | UAT nội bộ, thiết bị thật | PayOS sandbox | Testnet | Tắt | Thử có giám sát |
| R1 — Soft launch | 1 event, quota vé giới hạn | PayOS live | Production chain đã phê duyệt hoặc Web2-only theo ADR | Tắt | Tắt |
| R2 — Commercial | Nhiều event/gate | PayOS live | Production | Bật theo event | Bật theo event |

R1 chỉ dùng check-in online với mạng dự phòng. Resale và offline chỉ mở sau khi luồng cơ bản đã qua ít nhất hai chu kỳ đối soát ổn định.

## 3. Blocker hiện tại

Các mục sau là P0 và phải đóng trước R0:

1. GitHub `Pilot CI` phải xanh; hiện frontend build trên runner đang thất bại.
2. Tắt VNPay, VietQR thủ công và generic webhook trong pilot/production. VNPay IPN hiện có thể bỏ qua chữ ký khi thiếu secret.
3. Thiết kế lại thanh toán resale: `payments.order_id` tham chiếu `orders`, nhưng marketplace đang tìm payment bằng `listingId`.
4. Offline sync phải xác minh catalog revision, expiry, thời điểm scan và chữ ký thiết bị; không tin `scannedAt` do client tự gửi.
5. Docker init và migration runner phải dùng cùng lịch sử migration; không chạy lại `ALTER TABLE`/`CREATE INDEX`.
6. Bổ sung email verification, reset password và admin role assignment có audit.
7. Bổ sung integration/E2E/concurrency/security tests; bốn backend unit test hiện tại không đủ làm release gate.

## 4. Quyết định cần khóa trước khi code tiếp

- Pháp nhân nào là merchant of record và xuất hóa đơn.
- VietTicket hay organizer nhận tiền; khi nào organizer/seller được payout.
- Chính sách hủy event, refund, chargeback, phí nền tảng và phí không hoàn lại.
- Resale là sàn trung gian hay dịch vụ VietTicket trực tiếp vận hành.
- R1 bắt buộc blockchain production hay tạm dùng Web2 làm nguồn sự thật duy nhất.
- Production chain, confirmation count, gas sponsorship và quản lý relayer key.
- Dữ liệu định danh tối thiểu cần thu; tránh ảnh CCCD nếu không thật sự cần.
- Quy mô R1: event, vé/event, checkout đồng thời, gate và scanner.

Mỗi quyết định phải có ADR hoặc business specification được phê duyệt.

## 5. Lộ trình milestone

### M0 — Commercial specification và pháp lý (Tuần 1–2)

**Công việc**

- Viết state diagram cho purchase, refund, cancel, resale, payout, check-in và dispute.
- Lập data-flow map qua frontend, API, MySQL, Redis, log, PayOS, SMTP và blockchain.
- Threat model cho account takeover, forged webhook, duplicate mint, overselling, QR replay và insider access.
- ADR cho merchant of record, payment ledger, blockchain network và feature flags.
- Pháp lý duyệt điều khoản, privacy, refund/resale policy và consent versioning.
- Xác định thủ tục thông báo/đăng ký nền tảng thương mại điện tử với Bộ Công Thương.
- Đánh giá tác động xử lý/chuyển dữ liệu cá nhân nếu có.

**Gate**

- Business rule quan trọng không còn chỉ tồn tại trong code hoặc trao đổi miệng.
- Có người phê duyệt refund/payout/dispute.
- Pháp lý xác nhận dữ liệu cần thu và retention policy.

### M1 — Release pipeline, auth và payment security (Tuần 2–4)

**Trạng thái 21/08/2026:** Đã hoàn tất phần code và local release gate. Việc dùng
PayOS sandbox/SMTP thật, kết quả CI trên GitHub và branch protection phải được
xác nhận trên môi trường bên ngoài trước khi đóng gate phát hành R0.

**Công việc**

- Chỉ mount route PayOS trong `pilot|production`; provider khác trả `PROVIDER_DISABLED`.
- PayOS webhook xác minh raw payload, order code, amount, currency, status và transaction reference thực.
- Thêm `payment_attempts` và `webhook_receipts` với idempotency key; secure mode không sinh transaction ID giả.
- Thêm email verification, reset token một lần, revoke-all-sessions và admin role assignment có audit.
- Bảo vệ `/health/deep` và `/metrics`; dùng Redis-backed rate limit khi scale API.
- Tạo migration baseline, checksum, advisory lock và test nâng schema từ bản gần nhất.
- Sửa GitHub Actions để clean install/build giống Docker; bật branch protection.
- CI gồm clean install, lint/type check, backend/frontend/contract test, migration test, audit, secret scan và runtime smoke.

**Gate**

- CI xanh từ checkout sạch trên Linux.
- Chỉ PayOS hoạt động trong secure mode.
- Gửi cùng webhook 100 lần chỉ có một payment và một outbox event.
- Migration chạy lại không lỗi và không thay đổi dữ liệu.

### M2 — Payment ledger, order lifecycle và refund (Tuần 3–6)

**Dữ liệu đề xuất**

- `orders`: `PENDING_PAYMENT → PAID → FULFILLING → FULFILLED`, kèm nhánh cancel/refund/fail.
- `payment_attempts`: provider reference, amount, expiry, trạng thái mỗi lần tạo link.
- `ledger_entries`: bút toán bất biến cho charge, fee, organizer payable, refund và payout.
- `refunds`: amount, reason, provider reference, approver và trạng thái.
- `payouts`: kỳ đối soát, gross, fee, reserve, net và payment proof.

**Công việc**

- Một state machine quản lý order; transition sai trả `409`.
- Seat/inventory lock theo expiry; cleanup và reconciliation phải idempotent.
- Payment verified mới chuyển `FULFILLING`; chỉ cấp vé theo chain policy đã phê duyệt.
- Refund tạo bút toán đảo, không xóa payment; quyền vé bị hủy hoặc quarantine.
- Daily reconciliation so sánh PayOS, order, ledger, outbox và chain.
- Back-office queue cho mismatch, refund pending và fulfillment timeout.

**Gate**

- Ledger cân bằng cho mọi test scenario.
- E2E pass cho success, duplicate webhook, expired order, wrong amount, refund và provider timeout.
- Không cấp vé trước payment verified.

**Quyết định triển khai M2 (2026-08-25)**

**Trạng thái:** code và gate cục bộ đã hoàn tất; PayOS sandbox, testnet E2E và
release CI bên ngoài vẫn phải pass trước R0.

- Mỗi nghiệp vụ tài chính tạo một `ledger_transactions` duy nhất và nhiều dòng
  `ledger_entries` debit/credit; tổng debit phải bằng tổng credit trước khi commit.
- Charge được tách thành PayOS clearing, platform fee và organizer payable. Refund
  đảo đúng các dòng charge gốc; payout chỉ tiêu thụ organizer payable đã đối soát.
- Refund là quy trình back-office có phê duyệt và provider reference; không giả lập
  gọi hoàn tiền PayOS trong `pilot|production`.
- Order hết hạn dùng claim/row lock và cờ `inventory_released_at` để hoàn inventory,
  ghế và RTB đúng một lần. Ghế được gắn với order tới hết checkout.
- Reconciliation tạo `operational_issues` idempotent cho payment mismatch,
  ledger imbalance, fulfillment timeout, refund pending và outbox/chain mismatch.
- Thực hiện theo các wave: schema + domain state machine → payment/ledger →
  expiry/refund/reconciliation API → frontend trạng thái vận hành → migration,
  integration, concurrency và runtime smoke tests.

### M3 — Blockchain delivery và custody (Tuần 4–7)

**Trạng thái 25/08/2026:** phần code, migration/concurrency test, local-chain flow,
replacement/RPC/reorg simulation, Docker build và Fuji backend canary đã hoàn tất.
Release `32c2a5ae...689388` đã được đối chiếu live bytecode/roles; mint → convert →
register → mark-used và exact-key replay đều pass. Managed signer/KMS rehearsal và
external audit vẫn `NOT RUN`; vì vậy được bắt đầu M4 nhưng chưa được bật mainnet
hoặc nhận tiền thật.

- Chọn production chain bằng ADR dựa trên RPC, finality, chi phí và explorer.
- Deploy tạo release manifest bất biến: chain ID, address, ABI checksum, deploy tx và roles.
- Audit smart contract độc lập; xử lý mọi critical/high trước tài sản/tiền thật.
- Relayer key ở KMS/HSM hoặc managed signer; API/DB không đọc plaintext key.
- Worker lưu nonce, submitted/replacement tx, receipt, block hash và confirmation count.
- Reconciliation phát hiện reorg, dropped tx và DB/chain mismatch.
- Outbox có event key duy nhất và preflight/on-chain idempotency.
- Circuit breaker khi sai chain/address, RPC lỗi hoặc relayer gần hết gas.

**Gate**

- E2E testnet: purchase → mint RTB → convert RTT → assign → final ticket.
- Worker crash trước/sau broadcast không tạo duplicate asset.
- Đã diễn tập RPC outage, replacement tx và relayer rotation.
- Contract audit không còn critical/high.

**Quyết định triển khai M3 (2026-08-25)**

- R0 chạy Avalanche Fuji C-Chain (`43113`); production target là Avalanche
  C-Chain (`43114`) nhưng chỉ được kích hoạt sau external contract audit và diễn
  tập custody. Mỗi release khóa RPC chain ID, contract address, runtime code hash,
  deploy transaction/block và role holder trong manifest bất biến.
- `production` bắt buộc `RELAYER_SIGNER_MODE=rpc` trỏ tới managed signer/KMS/HSM;
  plaintext private key chỉ được dùng cho `development|pilot` và chỉ được inject
  vào blockchain worker, không nằm trong environment của API/outbox/reconcile.
- Mỗi outbox `event_key` ánh xạ đúng một logical blockchain transaction. Các lần
  broadcast/replacement là attempt con cùng nonce; receipt chỉ được xác nhận sau
  khi đúng chain, contract, status, block hash và đủ confirmations.
- Bổ sung operation key vào RTB mint vì ABI cũ không thể chứng minh idempotency
  sau crash giữa broadcast và lưu tx hash. Đây là ABI cộng thêm, bắt buộc redeploy
  testnet và phát hành manifest mới; ABI cũ không bị xóa.
- Circuit breaker mở khi sai chain/code hash/address, relayer dưới mức gas, RPC
  lỗi liên tiếp hoặc receipt reorg. Khi circuit mở, worker không broadcast giao
  dịch mới nhưng reconciliation vẫn tiếp tục kiểm tra giao dịch đã submitted.
- Thực hiện theo wave: domain/schema → signer/guard → delivery lifecycle → relayer
  và worker recovery → release manifest/reconciliation → local-chain E2E, chaos,
  rotation và Docker verification.

### M4 — Check-in online/offline an toàn (Tuần 5–8)

**Trạng thái 25/08/2026:** engineering implementation và automated acceptance đã
hoàn tất: Ed25519 QR/catalog/device receipt, exact assignment, revoke, audit mọi
attempt, MySQL two-gate concurrency, conflict queue, encrypted IndexedDB và metrics.
Physical-device rehearsal vẫn `NOT RUN`; vì vậy có thể chuẩn bị M5 nhưng chưa bật
R0 check-in thực tế. Runbook: `docs/M4_CHECKIN_RUNBOOK.md`.

**Quyết định triển khai M4 (2026-08-25):** Ed25519 được dùng thống nhất cho QR,
catalog và receipt thiết bị. Pilot từ chối mọi offline receipt không có chữ ký,
catalog envelope đầy đủ hoặc device sequence tăng đơn điệu. Server lưu public key,
catalog digest và mọi scan attempt; frontend giữ private key cùng encrypted local
queue/used-set trong IndexedDB. Chi tiết tại `docs/M4_CHECKIN_SECURITY_SPEC.md`.

**Online**

- QR Ed25519 chứa ticket, event, slot, nonce, key version và scope.
- Staff chỉ quét event/gate/device được phân công; assignment có API và audit.
- Ghi cả success, invalid, replay và expired với correlation ID.
- Hai gate quét đồng thời chỉ có đúng một success.

**Offline**

- Provision keypair riêng cho scanner; server lưu public key và revoke state.
- Catalog ký có event/gate/device/revision/expiry; thiết bị giữ nguyên catalog làm bằng chứng sync.
- Receipt ký bởi device, gồm scan ID, ticket, QR hash, catalog revision và sequence.
- Server xác minh device signature, catalog, scan window và chống clock/sequence rollback.
- Local used-set lưu bền vững và mã hóa; không cho xóa trước khi sync.
- Conflict đi vào operational queue, không tự ghi đè.

**Gate**

- Test thiết bị thật: mất mạng, restart, hết pin, sai giờ, revoke và hai gate quét cùng vé.
- Catalog/log scanner không chứa CCCD hoặc PII không cần thiết.
- Replay/tamper không tạo success thứ hai.

### M5 — Marketplace, escrow và payout (Tuần 6–10)

**Trạng thái 25/08/2026:** engineering implementation, MySQL/Redis integration và
Fuji ABI canary đã PASS. Release Fuji M5 là `1877a499...45c885`; listing on-chain,
hai buyer, webhook lặp, escrow/settlement, chain failure/refund, payout, cancel,
expiry và vé used/converted đều có automated evidence. Có thể bắt đầu M6 nhưng
chưa bật tiền thật vì PayOS sandbox thật, KYC/thuế, managed signer, audit độc lập
ABI mới và các gate M4/M6/M7 còn mở. Runbook: `docs/M5_MARKETPLACE_RUNBOOK.md`.

**Quyết định ABI:** ABI M3 cũ không thể tạo custodial listing qua backend và UUID
Web2 không thể dùng làm `uint256 listingId`. M5 thêm operator listing với
`MARKETPLACE_ROLE` riêng chỉ cấp cho contract Marketplace, lưu numeric chain
listing ID và bắt buộc chain-confirm trước khi mở listing cho thanh toán.

- Tạo `resale_orders` liên kết listing, buyer, seller, payment attempt, refund và payout.
- State machine: `ACTIVE → RESERVED → PAYMENT_PENDING → PENDING_CHAIN → SETTLED`, kèm timeout/compensation.
- Chain transfer lỗi sau payment phải chuyển hold/refund pending; chưa settlement thì chưa payout seller.
- Snapshot price cap, fee và royalty tại thời điểm tạo resale order.
- Row lock/version để chỉ một buyer thắng listing.
- Payout theo kỳ, có refund reserve và ledger reconciliation.
- Pháp lý/kế toán phê duyệt KYC, thuế và payout requirements cho seller.

**Gate**

- E2E pass cho sale, hai buyer, chain fail sau payment, refund, payout và vé đã used.
- Payment, fee, royalty, seller payable và refund luôn cân bằng.
- Resale mở bằng feature flag theo event.

### M6 — Hạ tầng production và observability (Tuần 7–11)

**Trạng thái 25/08/2026:** M6 repository engineering `PASS`: image/digest contract,
workload tách biệt, non-root/read-only/resources, blue-green traffic separation,
trace/log redaction, latency/saturation metrics, readiness theo schema, audit bất
biến, alert rules, restore cô lập và rollback M6 -> M5 -> M6 đều đã được diễn tập.
Bằng chứng nằm tại `docs/evidence/M6_ENGINEERING_EVIDENCE.md`. Các gate cloud thật
(HA/PITR, private network, WAF/TLS, secret manager, managed signer và alert
delivery) vẫn `NOT RUN` và được theo dõi tại `docs/M6_EXTERNAL_GATES.md`.

- Managed MySQL có HA/PITR và managed Redis phù hợp cho queue.
- HTTPS, HSTS, WAF/CDN, DNS/certificate rotation và private DB/Redis network.
- Secret manager cho JWT, encryption keys, PayOS, SMTP và relayer; có rotation runbook.
- Image pin bằng digest, non-root, resource limit và autoscaling.
- Blue/green hoặc canary; migration là job riêng trước khi switch traffic.
- Structured log tập trung, immutable audit log và retention/redaction policy.
- Metrics/trace cho latency, error, saturation, queue depth, outbox age, payment mismatch, relayer balance và gate conflict.
- Alert có severity, owner, escalation và runbook.

**SLO ban đầu cần phê duyệt**

- API availability 99,9%/tháng.
- Checkout API p95 < 500 ms, không tính thời gian ở provider.
- Online check-in p95 < 300 ms trong mạng mục tiêu.
- Webhook được xử lý hoặc đưa vào retry trong 60 giây.
- RPO MySQL ≤ 5 phút; RTO ≤ 60 phút.

**Gate**

- Restore cô lập đạt RPO/RTO; rollback image và forward-fix migration đã diễn tập.
- Alert payment mismatch, queue backlog, RPC outage và gate conflict đến đúng on-call.

### M7 — Quality, security và capacity (Tuần 9–12)

**Trạng thái 25/08/2026:** repository engineering đã PASS: security regression,
MySQL/Redis M2–M7 integration, final-inventory race, Docker Redis outage/recovery,
bounded load, restore drill, frontend build và contract tests. Evidence nằm tại
`docs/evidence/M7_ENGINEERING_EVIDENCE.md`; runbook tại
`docs/M7_RELEASE_RUNBOOK.md`. Chín external gate trong
`docs/M7_EXTERNAL_GATES.md` vẫn `NOT_RUN/OPEN`, nên tiền thật/mainnet vẫn NO-GO.

- Unit: state machine, crypto, price/quota và authorization.
- Integration: MySQL/Redis, migration, rollback, outbox recovery và webhook idempotency.
- E2E: verify account → queue → seat lock → PayOS → mint → convert → assign → QR → check-in → refund/resale.
- Concurrency: inventory cuối, cùng seat/listing, hai worker và hai scanner.
- Chaos: Redis restart, DB failover, RPC timeout, worker crash và duplicate/delayed webhook.
- Security: IDOR, role escalation, forged webhook, JWT reuse, QR replay, injection, SSRF, PII leak và rate-limit bypass.
- Load test ít nhất 2 lần forecast R1; ghi điểm bão hòa và capacity limit.

**Gate**

- Không critical/high chưa xử lý hoặc chưa có risk acceptance bằng văn bản.
- Test bắt buộc có log/báo cáo; có giới hạn capacity cho R1.

### M8 — Rehearsal, soft launch và mở rộng (Tuần 12–16)

**Trạng thái 25/08/2026:** repository implementation trên nhánh
`codex/m8-rehearsal-soft-launch` đã có launch-stage/allowlist, feature opt-in,
runtime stop switch, evaluator Go/No-Go, machine gate manifest, CI regressions và
runbook. Các kiểm chứng tự động đang được chốt; 11 external gate trong
`docs/M8_EXTERNAL_GATES.md` vẫn `NOT RUN`, nên commercial decision vẫn `NO_GO`.
M8 engineering không tự đóng các buổi rehearsal thật.

Repository verification: 12/12 M8 targeted tests, backend 156 pass/0 fail (6 DB
integration tests do CI riêng), frontend build và 21 contract tests đều pass;
chi tiết tại `docs/evidence/M8_ENGINEERING_EVIDENCE.md`.

**R0**

- Chạy event giả lập đầu-cuối với thiết bị và nhân sự thật.
- Đối soát PayOS sandbox, DB, ledger và chain.
- Diễn tập refund, mất RPC/Redis/mạng gate và rollback.
- Go/No-Go meeting có biên bản và người phê duyệt.

**R1**

- Một event, quota nhỏ, support/on-call trực lúc mở bán và check-in.
- PayOS live; resale/offline tắt.
- Canary traffic và daily reconciliation.
- Stop-the-line khi duplicate payment/mint/check-in, ledger lệch hoặc mất khả năng restore.

**R2**

- Chỉ mở resale sau hai chu kỳ payout/reconciliation thành công.
- Chỉ mở offline cho event đã rehearsal trên đúng scanner/gate.
- Tăng quota từng chiều; không tăng đồng thời event, checkout và gate.

## 6. Lịch sprint đề xuất

| Sprint | Tuần | Kết quả |
| --- | --- | --- |
| S0 | 1–2 | Spec, ADR, legal/data map, threat model |
| S1 | 2–4 | CI xanh, PayOS-only, auth recovery, migration baseline |
| S2 | 3–6 | Ledger, order lifecycle, refund, reconciliation |
| S3 | 4–7 | Chain pipeline, custody, worker reconciliation |
| S4 | 5–8 | Scanner hardening và device provisioning |
| S5 | 6–10 | Resale order, escrow, payout |
| S6 | 7–11 | Cloud, observability, secrets, DR |
| S7 | 9–12 | E2E, concurrency, chaos, security, load |
| S8 | 12–16 | R0 rehearsal, R1 soft launch |

Dependency bắt buộc:

`commercial spec → schema/migration → backend state machine → provider/chain → frontend/back-office → E2E → rehearsal → release`.

## 7. Verification tối thiểu

~~~bash
npm ci
npm --prefix backend test
npm --prefix frontend run build
npm --prefix contracts run compile
npm --prefix contracts test
npm audit --omit=dev --audit-level=high
docker compose --env-file .env.acceptance -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.acceptance -f docker-compose.prod.yml build --pull
~~~

CI phải có thêm migration, integration/E2E, security và runtime smoke. Credential sandbox chỉ chạy trong protected environment, không chạy từ pull request không tin cậy.

## 8. Go/No-Go cho tiền thật

Chỉ **GO** khi có bằng chứng cho tất cả mục:

- CI/branch protection xanh; release dùng immutable tag/digest.
- PayOS live merchant và webhook được xác nhận; reconciliation bằng 0.
- Không mock/fallback/default credential trong secure mode.
- Contract/network/ABI/roles đúng manifest; audit không còn critical/high.
- E2E, concurrency, chaos, security và load test đạt ngưỡng.
- Backup/restore, rollback và incident drill đạt trên target environment.
- HTTPS, secret manager, alert và on-call hoạt động.
- Legal/privacy/refund/resale/consent và hồ sơ TMĐT được phê duyệt.
- Có support channel, refund approver và incident commander.
- R1 có quota, circuit breaker và kế hoạch dừng an toàn.

Thiếu một bằng chứng là **NO-GO**; không chuyển thành việc “theo dõi sau phát hành”.

## 9. Tuân thủ cần tư vấn chuyên môn

Phần này không thay thế tư vấn pháp lý. Baseline cần rà soát:

- Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15, hiệu lực 01/01/2026.
- Luật Thương mại điện tử 2025, hiệu lực 01/07/2026, và thủ tục tại `online.gov.vn`.
- Luật Bảo vệ quyền lợi người tiêu dùng số 19/2023/QH15, hiệu lực 01/07/2024.
- Nghĩa vụ TMĐT, điều kiện giao dịch, khiếu nại, thuế/hóa đơn và lưu chứng từ.
- Quyền dữ liệu, đánh giá tác động xử lý/chuyển dữ liệu và thông báo sự cố.

Nguồn chính thức dùng để lập baseline:

- Cơ sở dữ liệu quốc gia về VBQPPL: Luật 91/2025/QH15.
- Cổng quản lý hoạt động TMĐT `online.gov.vn`: hướng dẫn đăng ký nền tảng và thông báo triển khai Luật TMĐT 2025.
- Cổng văn bản Chính phủ: Luật 19/2023/QH15 về bảo vệ quyền lợi người tiêu dùng.

## 10. Ngoài phạm vi đợt đầu

- Multi-region active-active; ERC-4337/social recovery nâng cao.
- Nhiều payment gateway; dynamic pricing/auction; cross-chain resale.
- Native mobile app nếu PWA/scanner web đáp ứng thiết bị mục tiêu.
- SLA enterprise và white-label multi-tenant đầy đủ.

Chỉ đưa các mục này vào sau khi R1 ổn định; không phân tán nguồn lực khỏi payment correctness, check-in safety và vận hành sự kiện.
