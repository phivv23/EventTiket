# ADR-0001: Avalanche C-Chain và relayer custody

- Trạng thái: Accepted cho R0; production activation có điều kiện
- Ngày: 2026-08-25

## Quyết định

VietTicket dùng Avalanche Fuji C-Chain (`chainId=43113`) cho R0 và chọn Avalanche
C-Chain mainnet (`chainId=43114`) làm production target. Mainnet vẫn bị khóa bằng
release gate cho tới khi smart contract audit, custody rehearsal và disaster
recovery hoàn tất.

Avalanche C-Chain giữ EVM/Solidity tương thích với code hiện tại. Tài liệu chính
thức công bố chain ID, RPC và explorer cho cả mainnet/Fuji tại:
https://build.avax.network/docs/primary-network và mô tả JSON-RPC tại:
https://build.avax.network/docs/rpcs/c-chain.

## Custody

Production worker dùng managed JSON-RPC signer có key nằm trong KMS/HSM. API,
outbox poller, reconciliation process và database không nhận plaintext key.
Private key môi trường chỉ được dùng ở development/pilot testnet. Key phải dành
riêng cho relayer để tránh nonce collision; nguyên tắc này cũng phù hợp hướng dẫn
KMS/exclusive relayer key của Avalanche:
https://build.avax.network/docs/cross-chain/avalanche-warp-messaging/run-relayer.

## Delivery invariants

- Một `event_key` chỉ tạo một logical on-chain operation.
- Mọi broadcast/replacement được lưu thành attempt; DB không finalize tài sản
  trước receipt đúng chain/contract, status thành công và đủ confirmation.
- RTB mint dùng operation key on-chain để retry/crash không tạo token thứ hai.
- Sai manifest, code hash, chain, số dư hoặc reorg sẽ mở circuit breaker.
- Release manifest chứa địa chỉ, runtime code hash, ABI hash, deploy tx/block và
  role holders; script không ghi đè manifest đã tồn tại.

## Hệ quả

M3 thêm ABI cho idempotent RTB mint và vì vậy phải redeploy Fuji. Mainnet address
không được dùng lại từ prototype. External audit vẫn là bằng chứng bắt buộc trước
khi xử lý tài sản hoặc tiền thật; test nội bộ không thay thế audit độc lập.
