const nodemailer = require("nodemailer");
require("dotenv").config();

class EmailService {
  constructor() {
    this.transporter = null;
    this.initTransporter();
  }

  initTransporter() {
    if (process.env.SMTP_HOST && process.env.SMTP_USER) {
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || "587", 10),
        secure: process.env.SMTP_SECURE === "true",
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });
      console.log("[EmailService] Configured SMTP Transport successfully");
    } else {
      // Mock / Preview transporter for local & test environments
      console.log("[EmailService] Running in Development/Mock mode (Emails logged to console & memory)");
    }
  }

  /**
   * Send Order Confirmation Email
   */
  async sendOrderConfirmationEmail(toEmail, { orderCode, eventName, totalAmount, rtbId }) {
    const subject = `[VietTicket] Xác nhận đơn hàng thành công - Mã đơn: ${orderCode}`;
    const formattedAmount = Number(totalAmount).toLocaleString("vi-VN") + " VND";

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #0f172a; color: #f8fafc;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="color: #6366f1; margin: 0;">🎟️ VIETTICKET CHAIN</h2>
          <p style="color: #94a3b8; font-size: 14px; margin-top: 4px;">Nền tảng vé thông minh Hybrid Web2/Web3</p>
        </div>
        <div style="background: rgba(30, 41, 59, 0.8); padding: 20px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.1);">
          <h3 style="color: #10b981; margin-top: 0;">🎉 Thanh toán đơn hàng thành công!</h3>
          <p style="font-size: 14px;">Cảm ơn bạn đã mua vé trên hệ thống VietTicket Chain.</p>
          <table style="width: 100%; font-size: 14px; color: #cbd5e1; border-collapse: collapse; margin-top: 12px;">
            <tr><td style="padding: 6px 0;"><strong>Mã đơn hàng:</strong></td><td style="text-align: right; color: #f8fafc; font-weight: bold;">${orderCode}</td></tr>
            <tr><td style="padding: 6px 0;"><strong>Sự kiện:</strong></td><td style="text-align: right; color: #818cf8;">${eventName}</td></tr>
            <tr><td style="padding: 6px 0;"><strong>Tổng tiền:</strong></td><td style="text-align: right; color: #34d399; font-weight: bold;">${formattedAmount}</td></tr>
            <tr><td style="padding: 6px 0;"><strong>Mã quyền mua (RTB):</strong></td><td style="text-align: right; color: #f59e0b; font-family: monospace;">${rtbId}</td></tr>
          </table>
        </div>
        <div style="margin-top: 20px; font-size: 13px; color: #94a3b8; line-height: 1.6;">
          <p>📌 <strong>Bước tiếp theo:</strong> Hãy truy cập vào mục <em>"Vé của tôi"</em> trong ứng dụng để chuyển đổi RTB sang vé RTT và gán thông tin người đi trước giờ diễn ra sự kiện.</p>
        </div>
        <div style="text-align: center; margin-top: 24px; font-size: 12px; color: #64748b;">
          © 2026 VietTicket Chain. Mọi quyền được bảo lưu.
        </div>
      </div>
    `;

    return await this.dispatchMail(toEmail, subject, htmlContent);
  }

  /**
   * Send Final E-Ticket Delivery Email
   */
  async sendTicketIssuedEmail(toEmail, { ticketCode, eventName, attendeeName, seatLabel, venueName, startAt }) {
    const subject = `[VietTicket] Vé điện tử chính thức sự kiện: ${eventName} (${ticketCode})`;
    const formattedDate = new Date(startAt).toLocaleString("vi-VN");

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #0f172a; color: #f8fafc;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="color: #6366f1; margin: 0;">🎟️ VIETTICKET CHAIN</h2>
          <p style="color: #94a3b8; font-size: 14px; margin-top: 4px;">Vé Điện Tử Chính Thức (E-Ticket)</p>
        </div>
        <div style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.2), rgba(168, 85, 247, 0.2)); padding: 20px; border-radius: 12px; border: 1px solid rgba(99, 102, 241, 0.4);">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="background: #10b981; color: white; padding: 4px 10px; border-radius: 20px; font-size: 12px; font-weight: bold;">HỢP LỆ (ACTIVE)</span>
            <span style="font-family: monospace; font-size: 14px; font-weight: bold; color: #f8fafc;">${ticketCode}</span>
          </div>
          <h3 style="color: white; margin: 16px 0 8px 0;">${eventName}</h3>
          <p style="color: #94a3b8; font-size: 13px; margin: 0 0 16px 0;">📍 ${venueName || "Sân vận động Quốc gia Mỹ Đình"} • ⏰ ${formattedDate}</p>
          
          <table style="width: 100%; font-size: 14px; color: #cbd5e1; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 12px;">
            <tr><td style="padding: 4px 0;"><strong>Khách tham dự:</strong></td><td style="text-align: right; color: #f8fafc; font-weight: bold;">${attendeeName}</td></tr>
            <tr><td style="padding: 4px 0;"><strong>Vị trí ghế:</strong></td><td style="text-align: right; color: #f59e0b; font-weight: bold;">${seatLabel || "Khán đài A (VIP)"}</td></tr>
          </table>
        </div>
        <div style="margin-top: 20px; font-size: 13px; color: #94a3b8; line-height: 1.6;">
          <p>📱 <strong>Hướng dẫn vào cổng:</strong> Vui lòng mở ứng dụng VietTicket trên điện thoại và xuất trình <strong>Mã Dynamic QR xoay vòng</strong> tại cổng soát vé. <em>(Ảnh chụp màn hình sẽ bị từ chối tự động)</em>.</p>
        </div>
        <div style="text-align: center; margin-top: 24px; font-size: 12px; color: #64748b;">
          © 2026 VietTicket Chain. An toàn • Minh bạch • Không vé giả.
        </div>
      </div>
    `;

    return await this.dispatchMail(toEmail, subject, htmlContent);
  }

  async sendEmailVerification(toEmail, verificationUrl) {
    const subject = "[VietTicket] Xác minh địa chỉ email";
    const htmlContent = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
        <h2>Xác minh email VietTicket</h2>
        <p>Nhấn nút bên dưới để kích hoạt tài khoản. Liên kết có hiệu lực trong 24 giờ.</p>
        <p><a href="${verificationUrl}" style="display:inline-block;padding:12px 18px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px">Xác minh email</a></p>
        <p>Nếu bạn không tạo tài khoản, hãy bỏ qua email này.</p>
      </div>`;
    return this.dispatchMail(toEmail, subject, htmlContent);
  }

  async sendPasswordReset(toEmail, resetUrl) {
    const subject = "[VietTicket] Đặt lại mật khẩu";
    const htmlContent = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
        <h2>Đặt lại mật khẩu VietTicket</h2>
        <p>Liên kết dưới đây có hiệu lực trong 30 phút và chỉ sử dụng được một lần.</p>
        <p><a href="${resetUrl}" style="display:inline-block;padding:12px 18px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px">Đặt lại mật khẩu</a></p>
        <p>Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email.</p>
      </div>`;
    return this.dispatchMail(toEmail, subject, htmlContent);
  }

  /**
   * Internal dispatcher
   */
  async dispatchMail(to, subject, html) {
    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: process.env.SMTP_FROM || '"VietTicket Support" <no-reply@vietticket.vn>',
          to,
          subject,
          html,
        });
        console.log(`[EmailService] Dispatched email to ${to}: ${info.messageId}`);
        return { success: true, messageId: info.messageId };
      } catch (err) {
        console.error(`[EmailService] Failed to send email to ${to}:`, err.message);
        return { success: false, error: err.message };
      }
    } else {
      console.log(`\n======================================================`);
      console.log(`📧 [MOCK EMAIL DISPATCHED]`);
      console.log(`   To: ${to}`);
      console.log(`   Subject: ${subject}`);
      console.log(`======================================================\n`);
      return { success: true, mock: true };
    }
  }
}

module.exports = new EmailService();
