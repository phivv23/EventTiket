# VietTicket Pilot Runbook

## Release gate

Pilot chỉ được mở khi CI xanh, không còn mock fallback ở APP_MODE=pilot, PayOS
sandbox webhook đã được xác minh, testnet contract/address/chain ID khớp nhau và
đã diễn tập backup/restore cùng rollback. Security finding mức critical/high chặn
release.

## Chuẩn bị

1. Tạo .env.pilot từ .env.example; đặt APP_MODE=pilot, URL HTTPS thật và SMTP giao dịch thật. Không dùng giá trị `replace-with-*`.
2. Sinh riêng access secret, refresh secret, PII key và credential key. Lưu secret
   trong secret manager, không commit file môi trường.
3. Tạo Ed25519 keypair. Chỉ API/worker được đọc private key; scanner chỉ nhận
   public key và key version.
4. Deploy lại contract M3 lên Fuji bằng `npm run deploy:fuji` trong thư mục
   `contracts`. Điền PayOS sandbox credentials, RPC, `chainId=43113`, relayer đã
   nạp test AVAX, ba contract address, `EXPECTED_RELEASE_ID` và đường dẫn host tới
   manifest bất biến vừa sinh.
5. Xác minh manifest có đúng runtime bytecode hash/ABI hash/deploy tx/block. API,
   poller và reconciliation không được nhận `RELAYER_PRIVATE_KEY`; compose chỉ
   inject khóa testnet vào `blockchain-worker`. Production phải dùng
   `RELAYER_SIGNER_MODE=rpc` với KMS/HSM signer.
6. Xác thực cấu hình:

   ~~~bash
   docker compose --env-file .env.pilot -f docker-compose.prod.yml config --quiet
   ~~~

## Deploy và kiểm tra

~~~bash
docker compose --env-file .env.pilot -f docker-compose.prod.yml build --pull
docker compose --env-file .env.pilot -f docker-compose.prod.yml up -d
docker compose --env-file .env.pilot -f docker-compose.prod.yml ps
curl --fail https://pilot.example.com/health
~~~

Ba tiến trình backend chạy độc lập: backend-api, outbox-poller và
blockchain-worker. Không scale poller/worker trước khi kiểm tra claim lease và
idempotency. Sau deploy, thực hiện một giao dịch sandbox từ checkout đến mint, một
check-in online, một check-in offline/sync và một webhook lặp lại. Dừng pilot nếu
có duplicate mint/payment/check-in.

## Theo dõi và cảnh báo

Theo dõi API error/latency, payment mismatch, failed check-in, queue depth, tuổi
outbox lâu nhất, dead-letter count, RPC error và số dư relayer. Mọi request cần có
correlation ID. `/live` chỉ kiểm tra tiến trình; `/ready` kiểm tra dependency và
schema. Health công khai không được lộ lỗi nội bộ hoặc secret.

| Sự cố | Phản ứng đầu tiên |
| --- | --- |
| Payment mismatch/webhook giả | Dừng cấp vé, giữ log/hash, đối soát PayOS |
| Queue/outbox backlog tăng | Dừng deploy, kiểm tra Redis/RPC/lease; không replay thiếu idempotency |
| RPC outage | Giữ PENDING_CHAIN, không đánh dấu CONFIRMED |
| Hai gate nhận cùng vé | Khóa vé, giữ cả hai scan record, chuyển conflict cho vận hành |
| Relayer gần hết gas | Dừng thao tác on-chain mới và nạp test token theo quy trình |

## Rollback

Giữ image tag của release trước. Khi rollback, dừng traffic ghi mới, chụp backup,
scale poller/worker về 0, chạy image cũ và chỉ mở worker sau khi xác minh schema
tương thích. Không rollback migration phá hủy; phục hồi vào database mới theo
BACKUP_RESTORE.md rồi chuyển traffic sau đối soát.

## Kết thúc pilot

Xuất audit/payment/check-in report, revoke test credentials, xoay relayer/API keys
nếu đã chia sẻ cho nhà vận hành và ghi lại mọi manual intervention. Pilot không tự
động được nâng thành production.
