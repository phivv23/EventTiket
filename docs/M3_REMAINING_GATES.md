# M3 — các gate còn phải hoàn thiện

**Trạng thái 25/08/2026:** M3 engineering/Fuji testnet đã PASS và đủ điều kiện
để phát triển M4. Tài liệu này không cho phép hiểu nhầm trạng thái đó thành phê
duyệt mainnet hoặc tiền thật.

## Gate còn mở

| Gate | Trạng thái | Điều kiện đóng |
| --- | --- | --- |
| Audit smart contract độc lập | NOT RUN | Báo cáo của đơn vị độc lập; không còn finding critical/high; finding medium có owner và hạn xử lý. |
| Managed signer/KMS/HSM | NOT RUN | Worker dùng signer được quản lý; API/outbox/reconcile không có key; diễn tập rotation, mất quyền truy cập và recovery có bằng chứng. |
| Mainnet release | BLOCKED | Chỉ tạo sau hai gate trên; deploy address/ABI/bytecode/role mới và manifest bất biến, không tái sử dụng manifest Fuji. |
| Protected-branch release | PENDING | Pull request được review, Pilot CI xanh trên commit merge và branch protection bắt buộc status checks. |
| Dependency frontend | OPEN | Xử lý hoặc chấp nhận rủi ro có thời hạn cho hai cảnh báo `react-router` mức moderate; chạy lại audit. |

## Ranh giới phát hành

- Fuji release M3 `32c2a5ae...689388` đã bị supersede bởi M5 release
  `1877a499...45c885` sau thay đổi ABI marketplace. Mọi audit/release sau M5 phải
  dùng bytecode/ABI/manifest mới; release cũ chỉ còn là historical evidence.
- Fuji release mới chỉ là testnet evidence, không chứa tài sản có giá trị thật.
- Không bật mainnet, resale settlement hoặc tiền thật trước khi các gate phía trên
  được đóng và M4/M5/M6/M7 đạt acceptance tương ứng.
- PayOS live, thiết bị gate thật và runbook sự cố là gate của các milestone khác;
  việc M3 testnet PASS không thay thế chúng.

Owner phát hành phải đính kèm báo cáo audit, biên bản custody rehearsal, link CI
của merge commit và release manifest mainnet vào release record.
