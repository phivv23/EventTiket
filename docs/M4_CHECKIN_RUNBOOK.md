# M4 Secure Check-in Runbook

## Trạng thái và phạm vi

M4 engineering gate hỗ trợ check-in online/offline bằng Ed25519, scanner được
provision theo đúng event/gate/device, catalog ký có thời hạn và receipt thiết bị
có sequence tăng đơn điệu. CI không thể thay thế diễn tập camera/trình duyệt/nguồn
điện trên thiết bị thật; checklist cuối tài liệu phải được ký trước R0.

## Provision và thu hồi scanner

1. Scanner mở trang quét, tạo Ed25519 keypair trong WebCrypto. Private key
   non-extractable và queue/used-set được mã hóa trong IndexedDB.
2. Admin/organizer đối chiếu device ID và public SPKI PEM trực tiếp trên thiết bị.
3. Gọi `POST /api/checkins/devices/provision` với `deviceId`, `name`, `publicKey`,
   `staffId`, `eventId`, `gateId`. Không gửi private key lên server.
4. Staff tải `GET /api/checkins/assignments`; chỉ assignment đúng device mới được
   chọn. Tải catalog đúng event/gate/device khi còn mạng.
5. Khi mất hoặc thay thiết bị, gọi
   `POST /api/checkins/devices/:deviceId/revoke`. Catalog cũ bị revoke và mọi sync
   tiếp theo phải bị từ chối.

## Vận hành tại gate

- Online: mỗi lần quét tạo UUID `scanId`; API kiểm tra QR scope, assignment và khóa
  hàng ticket. Hai gate chỉ có một success.
- Offline: không xóa IndexedDB/site data. Scanner kiểm tra chữ ký QR, catalog
  window/scope và local used-set; ký receipt gồm QR hash, revision và sequence.
- Khi có mạng: gửi nguyên signed catalog cùng receipt. Chỉ xóa queue đã được server
  trả kết quả; giữ used-set để chặn quét lặp tại thiết bị.
- `CONFLICT` nghĩa là gate khác đã thắng. Không cho khách đi qua lần hai; ghi nhận
  gate, device, scanId và chuyển issue cho trưởng ca.

## Cảnh báo và xử lý sự cố

| Tín hiệu | Ngưỡng R0 | Hành động |
| --- | --- | --- |
| `vietticket_checkin_conflicts_open` | `> 0` trong 1 phút | Cảnh báo trưởng gate; đối chiếu hai receipt, camera và ticket; chỉ resolve issue sau quyết định vận hành. |
| `vietticket_checkin_processing_stale` | `> 0` trong 2 phút | Kiểm tra DB/Redis/API; không quét lại bằng scanId mới trước khi tra attempt cũ. |
| Tốc độ tăng `vietticket_checkin_rejected_total` | > 10/phút/gate | Kiểm tra sai giờ, catalog hết hạn, key/device bị revoke hoặc QR giả mạo. |
| Outbox `MARK_TICKET_USED` tồn đọng | > 2 phút | Giữ Web2 ở pending-chain, kiểm tra worker/RPC theo M3 runbook; không xác nhận on-chain thủ công. |

Không sửa trực tiếp ticket/checkin/sequence trong DB. Mọi quyết định resolve conflict
phải đi qua back-office operational issue và audit log.

## Diễn tập thiết bị thật bắt buộc

- [ ] Hai điện thoại/scanner tại hai gate quét cùng một vé online: đúng một success.
- [ ] Hai thiết bị mất mạng quét cùng vé rồi sync: một success, một conflict.
- [ ] Tắt mạng, restart browser và restart thiết bị: queue/used-set vẫn tồn tại.
- [ ] Mô phỏng hết pin giữa lúc quét và lúc sync: receipt không bị nhân đôi.
- [ ] Chỉnh giờ quá năm phút và ngoài catalog window: server từ chối.
- [ ] Revoke thiết bị khi offline; khi online lại, catalog/sync bị từ chối.
- [ ] Xóa site data có kiểm soát: thiết bị trở thành identity mới và phải provision lại.
- [ ] Kiểm tra catalog, log và IndexedDB export không có CCCD/PII không cần thiết.

Lưu model/OS/browser, event/gate/device ID, scan IDs, ảnh màn hình kết quả và người
chứng kiến vào release evidence. Nếu chưa chạy, ghi `NOT RUN`, không ghi `PASS`.
