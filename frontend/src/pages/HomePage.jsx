import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import {
  Calendar,
  MapPin,
  ShieldCheck,
  ArrowRight,
  Sparkles,
  Zap,
  Lock,
  Search,
  Tag,
  Users,
  Compass,
} from "lucide-react";

export default function HomePage() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedCity, setSelectedCity] = useState("all");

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

  const filteredEvents = events.filter((e) => {
    const matchesSearch = !search.trim() ||
      e.name.toLowerCase().includes(search.toLowerCase()) ||
      (e.venue_name && e.venue_name.toLowerCase().includes(search.toLowerCase())) ||
      (e.venue_location && e.venue_location.toLowerCase().includes(search.toLowerCase()));

    const matchesCity = selectedCity === "all" ||
      (e.venue_location && e.venue_location.toLowerCase().includes(selectedCity.toLowerCase())) ||
      (e.venue_name && e.venue_name.toLowerCase().includes(selectedCity.toLowerCase()));

    return matchesSearch && matchesCity;
  });

  return (
    <div className="space-y-12">
      {/* Hero Section */}
      <section className="relative rounded-3xl overflow-hidden glass-card p-8 md:p-14 glow-gradient border border-indigo-500/20">
        <div className="max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-bold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            Kiến trúc Vé Thông Minh Thế Hệ Mới
          </div>
          <h1 className="text-4xl md:text-5xl lg:text-6xl font-black tracking-tight text-white leading-tight">
            Nền tảng Vé Sự Kiện <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-violet-400 to-pink-400">Blockchain & Dynamic QR</span>
          </h1>
          <p className="text-slate-300 text-base md:text-lg leading-relaxed">
            Áp dụng mô hình chuẩn quốc tế FIFA 2026: <strong>Right-to-Buy (RTB)</strong>, <strong>Right-to-Ticket (RTT)</strong>, kiểm soát giá trần Resale bằng Smart Contract và Dynamic QR xoay vòng chống vé giả tuyệt đối.
          </p>
          <div className="flex flex-wrap gap-4 pt-2">
            <a
              href="#events"
              className="px-6 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition-all hover:scale-105"
            >
              Xem sự kiện mở bán <ArrowRight className="w-4 h-4" />
            </a>
            <Link
              to="/marketplace"
              className="px-6 py-3.5 rounded-2xl bg-slate-900/90 hover:bg-slate-800 text-slate-200 font-bold text-sm border border-slate-700 transition-colors flex items-center gap-2"
            >
              <Tag className="w-4 h-4 text-emerald-400" /> Sàn Resale Price Cap
            </Link>
          </div>
        </div>
      </section>

      {/* Feature Pillars */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-3 hover:border-indigo-500/40 transition-all">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
            <Zap className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-white text-lg">Mô hình RTB & RTT Độc Quyền</h3>
          <p className="text-slate-400 text-sm leading-relaxed">
            Token hóa quyền mua trước khi chốt lịch, phân tầng giao dịch linh hoạt và minh bạch trên Hardhat/EVM Relayer.
          </p>
        </div>
        <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-3 hover:border-emerald-500/40 transition-all">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-white text-lg">Khống Chế Giá Trần (Price Cap)</h3>
          <p className="text-slate-400 text-sm leading-relaxed">
            Smart Contract tự động chặn mọi hành vi bán lại vượt quá 110% giá gốc, triệt tiêu nạn phe vé chợ đen.
          </p>
        </div>
        <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-3 hover:border-amber-500/40 transition-all">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <Lock className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-white text-lg">Dynamic QR Chữ Ký Số</h3>
          <p className="text-slate-400 text-sm leading-relaxed">
            QR xoay vòng 15 giây/lần với HMAC signature và bảo vệ replay 1 lần, chống chụp màn hình 100%.
          </p>
        </div>
      </section>

      {/* Event Listing Section with Filter */}
      <section id="events" className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white">Sự kiện đang mở bán</h2>
            <p className="text-sm text-slate-400">Chọn sự kiện để đặt quyền mua RTB hoặc vé chính thức</p>
          </div>

          {/* Quick Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Tìm sự kiện..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">Tất cả địa điểm</option>
              <option value="Hà Nội">Hà Nội</option>
              <option value="Hồ Chí Minh">TP. Hồ Chí Minh</option>
              <option value="Đà Nẵng">Đà Nẵng</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="text-center py-20 text-slate-400">Đang tải danh sách sự kiện...</div>
        ) : filteredEvents.length === 0 ? (
          <div className="glass-card rounded-3xl p-12 text-center border border-slate-800 space-y-4 max-w-lg mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center mx-auto text-indigo-400">
              <Calendar className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h3 className="text-xl font-bold text-white">Chưa tìm thấy sự kiện phù hợp</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Hãy thử thay đổi từ khóa tìm kiếm hoặc vào Dashboard Ban tổ chức để phát hành sự kiện mới.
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
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredEvents.map((event) => (
              <div
                key={event.id}
                className="glass-card rounded-3xl overflow-hidden border border-slate-800 hover:border-indigo-500/50 transition-all group flex flex-col justify-between"
              >
                <div className="relative h-52 overflow-hidden">
                  <img
                    src={event.banner_url || "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800"}
                    alt={event.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <div className="absolute top-3 right-3 px-3 py-1 rounded-full text-[11px] font-bold uppercase bg-indigo-600/90 backdrop-blur-md text-white border border-indigo-400/30 shadow-lg">
                    {event.sales_status}
                  </div>
                  {event.resale_enabled && (
                    <div className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3" /> Price Cap {Number(event.max_price_multiplier)}x
                    </div>
                  )}
                </div>

                <div className="p-6 space-y-4 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <h3 className="text-xl font-bold text-white group-hover:text-indigo-300 transition-colors leading-snug">
                      {event.name}
                    </h3>
                    <p className="text-slate-400 text-xs line-clamp-2 leading-relaxed">{event.description}</p>
                  </div>

                  <div className="space-y-2 text-xs text-slate-300 pt-3 border-t border-slate-800">
                    <div className="flex items-center gap-2 text-slate-300">
                      <Calendar className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span>{new Date(event.start_at).toLocaleString("vi-VN")}</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-300">
                      <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span className="truncate">{event.venue_name} - {event.venue_location}</span>
                    </div>
                  </div>

                  <Link
                    to={`/events/${event.id}`}
                    className="w-full py-3 rounded-2xl bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white font-bold text-xs flex items-center justify-center gap-2 border border-indigo-500/30 transition-all mt-2 group-hover:shadow-lg group-hover:shadow-indigo-600/20"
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
