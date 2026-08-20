import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, FileCheck2, LockKeyhole, RefreshCcw } from "lucide-react";

const documents = {
  terms: {
    title: "Điều khoản sử dụng",
    summary: "Các nguyên tắc áp dụng khi tạo tài khoản, mua, nhận và sử dụng vé trên VietTicket.",
    icon: FileCheck2,
    sections: [
      ["Tài khoản và định danh", "Bạn chịu trách nhiệm bảo vệ thông tin đăng nhập và cung cấp thông tin người tham dự chính xác. Không được dùng danh tính của người khác khi chưa có sự đồng ý."],
      ["Đặt vé và thanh toán", "Đơn chỉ được xác nhận sau khi hệ thống nhận trạng thái thanh toán hợp lệ. Vé hoặc quyền vé đang chờ xử lý blockchain chưa được xem là phát hành hoàn tất."],
      ["Sử dụng vé", "Mỗi vé chỉ có giá trị cho sự kiện, khung giờ và người tham dự thể hiện trên vé. Mã QR không được chia sẻ, sao chép hoặc dùng lại sau khi check-in."],
      ["Pilot testnet", "Phiên bản pilot có thể dùng blockchain testnet và cổng thanh toán sandbox. VietTicket sẽ hiển thị rõ trạng thái xử lý để người dùng không nhầm với giao dịch đã hoàn tất."],
    ],
  },
  privacy: {
    title: "Chính sách quyền riêng tư",
    summary: "Cách VietTicket thu thập và xử lý dữ liệu tài khoản, người tham dự và hoạt động check-in.",
    icon: LockKeyhole,
    sections: [
      ["Dữ liệu được xử lý", "Hệ thống xử lý thông tin liên hệ, dữ liệu giao dịch, thông tin định danh người tham dự và nhật ký bảo mật cần thiết để phát hành, chuyển nhượng và kiểm tra vé."],
      ["Mục đích sử dụng", "Dữ liệu được dùng để xác minh quyền sở hữu, chống gian lận, thực hiện check-in, hỗ trợ khách hàng và đáp ứng nghĩa vụ pháp lý."],
      ["Bảo vệ dữ liệu", "Dữ liệu định danh nhạy cảm được giới hạn quyền truy cập và không được đưa vào danh mục QR offline. Scanner chỉ nhận dữ liệu tối thiểu cần cho việc kiểm tra vé."],
      ["Quyền của bạn", "Bạn có thể yêu cầu xem, sửa hoặc hạn chế xử lý dữ liệu theo quy định áp dụng. Một số dữ liệu giao dịch và kiểm toán có thể phải được lưu trong thời hạn bắt buộc."],
    ],
  },
  resale: {
    title: "Chuyển nhượng và hoàn tiền",
    summary: "Quy tắc cho giao dịch thứ cấp, giới hạn giá, hủy giao dịch và hoàn tiền trong pilot.",
    icon: RefreshCcw,
    sections: [
      ["Chuyển nhượng", "Chỉ RTT đủ điều kiện mới được tặng hoặc niêm yết. Vé đã định danh, đã sử dụng, hết thời hạn chuyển nhượng hoặc đang xử lý blockchain không thể chuyển tiếp."],
      ["Giới hạn giá", "Giá bán lại phải tuân thủ giới hạn của sự kiện và các khoản phí được hiển thị trước khi xác nhận. Người bán chỉ nhận tiền sau khi giao dịch hoàn tất."],
      ["Giao dịch đang xử lý", "Khi thanh toán hoặc chuyển quyền on-chain đang chờ, tài sản được giữ ở trạng thái an toàn. Không gửi lại thao tác trừ khi giao diện cho phép thử lại."],
      ["Hủy và hoàn tiền", "Giao dịch thất bại hoặc hết hạn được hoàn theo phương thức thanh toán ban đầu sau khi đối soát. Vé sự kiện bị hủy được xử lý theo thông báo của ban tổ chức."],
    ],
  },
};

export default function LegalPage({ document }) {
  const content = documents[document] || documents.terms;
  const Icon = content.icon;

  return (
    <article className="max-w-4xl mx-auto py-6 space-y-8">
      <Link to="/" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors">
        <ArrowLeft className="w-4 h-4" /> Quay lại trang sự kiện
      </Link>
      <header className="space-y-4 border-b border-slate-800 pb-8">
        <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center">
          <Icon className="w-6 h-6 text-indigo-300" />
        </div>
        <h1 className="text-3xl sm:text-4xl font-black text-white">{content.title}</h1>
        <p className="text-slate-300 leading-relaxed max-w-2xl">{content.summary}</p>
        <p className="text-xs text-slate-500">Cập nhật ngày 20/08/2026. Áp dụng cho giai đoạn pilot.</p>
      </header>
      <div className="grid gap-8 md:grid-cols-[12rem_1fr]">
        <aside className="text-sm text-slate-500">VietTicket Chain</aside>
        <div className="space-y-8">
          {content.sections.map(([heading, body]) => (
            <section key={heading} className="space-y-2">
              <h2 className="text-lg font-bold text-white">{heading}</h2>
              <p className="text-sm leading-7 text-slate-300">{body}</p>
            </section>
          ))}
        </div>
      </div>
      <div className="border-t border-slate-800 pt-6 text-sm text-slate-400">
        Cần hỗ trợ về chính sách? Liên hệ bộ phận vận hành của sự kiện trước khi thực hiện giao dịch.
      </div>
    </article>
  );
}
