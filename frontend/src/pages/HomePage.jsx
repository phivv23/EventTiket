import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import { Calendar, MapPin, ShieldCheck, ArrowRight, Sparkles, Zap, Lock } from "lucide-react";

export default function HomePage() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchEvents() {
      try {
        const res = await api.get("/events");
        setEvents(res.data || []);
      } catch (err) {
        console.error("Failed to load events:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchEvents();
  }, []);

  return (
    <div className="space-y-12">
      {/* Hero Section */}
      <section className="relative rounded-3xl overflow-hidden glass-card p-8 md:p-14 glow-gradient border border-indigo-500/20">
        <div className="max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-semibold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            Kiến trúc Vé Thông Minh Thế Hệ Mới
          </div>
          <h1 className="text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-tight">
            Nền tảng Vé Sự Kiện <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-violet-400 to-pink-400">Blockchain & Dynamic QR</span>
          </h1>
          <p className="text-slate-300 text-base md:text-lg leading-relaxed">
            Áp dụng mô hình chuẩn quốc tế FIFA 2026: <strong>Right-to-Buy (RTB)</strong>, <strong>Right-to-Ticket (RTT)</strong>, kiểm soát giá trần Resale bằng Smart Contract và Dynamic QR xoay vòng chống vé giả tuyệt đối.
          </p>
          <div className="flex flex-wrap gap-4 pt-2">
            <a href="#events" className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition-all hover:gap-3">
              Xem sự kiện nổi bật <ArrowRight className="w-4 h-4" />
            </a>
            <Link to="/marketplace" className="px-6 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold border border-slate-700 transition-colors">
              Khám phá Marketplace Resale
            </Link>
          </div>
        </div>
      </section>

      {/* Feature Badges */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-card p-6 rounded-2xl border border-slate-800 space-y-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
            <Zap className="w-5 h-5" />
          </div>
          <h3 className="font-bold text-white text-lg">Mô hình RTB & RTT Độc Quyền</h3>
          <p className="text-slate-400 text-sm">Token hóa quyền mua trước khi chốt lịch, phân tầng giao dịch linh hoạt và minh bạch trên Hardhat/EVM.</p>
        </div>
        <div className="glass-card p-6 rounded-2xl border border-slate-800 space-y-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h3 className="font-bold text-white text-lg">Khống Chế Giá Trần (Price Cap)</h3>
          <p className="text-slate-400 text-sm">Smart Contract tự động chặn mọi hành vi bán lại vượt quá 110% giá gốc, triệt tiêu nạn phe vé chợ đen.</p>
        </div>
        <div className="glass-card p-6 rounded-2xl border border-slate-800 space-y-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <Lock className="w-5 h-5" />
          </div>
          <h3 className="font-bold text-white text-lg">Dynamic QR Chữ Ký Số</h3>
          <p className="text-slate-400 text-sm">QR xoay vòng 15 giây/lần với HMAC signature và bảo vệ replay 1 lần, chống chụp màn hình 100%.</p>
        </div>
      </section>

      {/* Event Listing */}
      <section id="events" className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-white">Sự kiện đang mở bán</h2>
            <p className="text-sm text-slate-400">Chọn sự kiện để đặt quyền mua RTB hoặc vé chính thức</p>
          </div>
        </div>

        {loading ? (
          <div className="text-center py-16 text-slate-400">Đang tải danh sách sự kiện...</div>
        ) : events.length === 0 ? (
          <div className="glass-card rounded-3xl p-12 text-center border border-slate-800 space-y-4 max-w-lg mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center mx-auto text-indigo-400">
              <Calendar className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h3 className="text-xl font-bold text-white">Chưa có sự kiện nào được mở bán</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Hệ thống đang ở trạng thái sạch (Clean State) sẵn sàng cho sự kiện thực tế đầu tiên. Bạn là Ban tổ chức? Hãy đăng nhập để phát hành sự kiện.
              </p>
            </div>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-lg shadow-indigo-600/30 transition-all hover:scale-105"
            >
              + Tạo Sự Kiện Mới Trong Dashboard BTC
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {events.map((event) => (
              <div key={event.id} className="glass-card rounded-2xl overflow-hidden border border-slate-800 hover:border-indigo-500/40 transition-all group flex flex-col justify-between">
                <div className="relative h-48 overflow-hidden">
                  <img
                    src={event.banner_url || "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800"}
                    alt={event.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <div className="absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-bold uppercase bg-indigo-600/90 backdrop-blur-md text-white border border-indigo-400/30">
                    {event.sales_status}
                  </div>
                </div>

                <div className="p-6 space-y-4 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <h3 className="text-xl font-bold text-white group-hover:text-indigo-400 transition-colors">
                      {event.name}
                    </h3>
                    <p className="text-slate-400 text-sm line-clamp-2">{event.description}</p>
                  </div>

                  <div className="space-y-2 text-xs text-slate-300 pt-2 border-t border-slate-800">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-indigo-400" />
                      <span>{new Date(event.start_at).toLocaleString("vi-VN")}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-emerald-400" />
                      <span>{event.venue_name} - {event.venue_location}</span>
                    </div>
                  </div>

                  <Link
                    to={`/events/${event.id}`}
                    className="w-full py-2.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white font-semibold text-sm flex items-center justify-center gap-2 border border-indigo-500/30 transition-all mt-4"
                  >
                    Xem chi tiết & Mua RTB <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
