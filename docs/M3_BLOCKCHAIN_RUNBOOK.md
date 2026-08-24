# M3 Blockchain Delivery Runbook

## Phạm vi release

R0 chỉ chạy Avalanche Fuji (`chainId=43113`). C-Chain mainnet (`43114`) bị khóa
cho tới khi có audit độc lập không còn finding critical/high, diễn tập custody và
phục hồi hoàn tất. Mỗi lần thay contract phải tạo release manifest mới; không sửa
hoặc ghi đè manifest đã phát hành.

## Deploy Fuji

1. Chạy `npm run wallet:fuji` để tạo wallet riêng trong `.secrets/` (git-ignored),
   sau đó nạp test AVAX từ faucet. Script từ chối ghi đè file credential.
2. Chạy `npm run readiness:fuji`; script từ chối public Hardhat key, sai chain ID
   và số dư dưới ngưỡng.
3. Đặt `RELAYER_PRIVATE_KEY` cho deployer chỉ trong phiên deploy và
   `RELAYER_SIGNER_ADDRESS` cho worker.
4. Chạy `npm run compile`, `npm test`, rồi
   `$env:ENV_FILE='..\\.secrets\\fuji-relayer.env'; npm run deploy:fuji` trong
   `contracts/`.
5. Lưu ba address, `EXPECTED_RELEASE_ID` và file manifest được in ra. Đối chiếu
   deploy transaction/block trên Snowtrace và giữ file manifest read-only.
6. Chạy lại `readiness:fuji` với `MANIFEST_PATH` để đối chiếu digest, live bytecode
   và role holder trên Fuji.
7. Inject manifest vào `/run/vietticket/deployment-manifest.json`. Chỉ worker nhận
   signing credential. API, poller, reconciliation và database không nhận khóa.

Worker sẽ từ chối broadcast khi chain ID, address, runtime code hash, release ID
hoặc số dư relayer không khớp. Receipt chỉ được xác nhận khi đúng contract, thành
công, nằm trong block và đủ confirmation.

Release Fuji M3 hiện tại và bằng chứng canary nằm tại
[`docs/evidence/M3_FUJI_RELEASE_32c2a5ae.md`](evidence/M3_FUJI_RELEASE_32c2a5ae.md).
Không tái sử dụng address/manifest này cho mainnet.

## Acceptance rehearsal

- Chạy sandbox checkout đến `MINT_RTB`, convert RTT, register/assign ticket và
  check-in; lưu order ID, event key, tx hash và explorer link.
- Dừng worker ngay sau broadcast. Khởi động lại và xác nhận cùng `event_key` trả
  đúng token cũ, không mint token thứ hai.
- Tắt RPC trước broadcast và sau broadcast; Web2 phải ở trạng thái chờ, không
  được finalize giả.
- Giữ một transaction pending quá `BLOCKCHAIN_REPLACEMENT_AFTER_MS`; replacement
  phải dùng cùng nonce, fee tăng trong cap và attempt cũ thành `REPLACED`.
- Chạy hai worker claim cùng outbox event; chỉ có một logical operation và một
  nonce lease.

## Circuit breaker và reconciliation

| Lý do | Xử lý |
| --- | --- |
| `CHAIN_MISMATCH` / `RELEASE_MISMATCH` | Dừng worker, kiểm tra RPC và manifest; không bypass circuit. |
| `CONTRACT_CODE_MISMATCH` | Coi là sự cố nghiêm trọng; khóa ghi, đối chiếu deploy/reorg và audit log. |
| `RELAYER_LOW_BALANCE` | Nạp test AVAX theo quy trình rồi để health probe đóng circuit. |
| `CHAIN_TX_DROPPED` | Kiểm tra nonce/mempool; worker được phép replacement cùng nonce. |
| `CHAIN_REORG` | Dừng finalization, giữ issue mở và đối soát mọi Web2 entity liên quan trước khi resume. |

Reconciliation chạy riêng, cập nhật confirmation depth và tạo operational issue
idempotent cho dropped/reorg. Không tự sửa ownership hoặc payout sau reorg; cần
phê duyệt vận hành vì có thể phải compensate.

## Rotation relayer

1. Dừng worker và đợi transaction đang pending được xác nhận hoặc ghi nhận đầy đủ.
2. Cấp đúng năm role ghi trong manifest cho signer mới; không revoke signer cũ
   trước khi kiểm tra pending nonce.
3. Tạo deployment manifest/release mới có role holders mới, cấu hình signer mới và
   nạp gas.
4. Chạy canary mint trên Fuji. Nonce ledger được tách theo `(chainId,address)`.
5. Khi canary và reconciliation xanh, revoke role signer cũ và lưu bằng chứng.

## Bằng chứng release bắt buộc

CI, migration chạy hai lần, MySQL concurrency integration, local-chain flow,
Docker build/smoke, Fuji explorer evidence, key rotation rehearsal và báo cáo audit
phải được gắn vào release. Thiếu Fuji credential hoặc external audit đồng nghĩa
gate đó là `NOT RUN`, không phải `PASS`.
