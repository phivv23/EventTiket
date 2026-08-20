import React, { useEffect, useState } from "react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../context/ToastContext";
import {
  ShoppingBag,
  ShieldCheck,
  Tag,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  Calendar,
  MapPin,
  Sparkles,
  Info,
  X,
  Lock,
} from "lucide-react";

export default function MarketplacePage() {
  const { user } = useAuth();
  const toast = useToast();

  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [buyingId, setBuyingId] = useState(null);

  // Filters State
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [maxPrice, setMaxPrice] = useState("");

  // Confirmation / Fee breakdown modal
  const [selectedListing, setSelectedListing] = useState(null);

  const fetchListings = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (sortBy) params.sortBy = sortBy;
      if (maxPrice) params.maxPrice = maxPrice;

      const res = await api.get("/marketplace/listings", { params });
      setListings(res.data || []);
    } catch (err) {
      console.error("Failed to load listings:", err);
      setLoadError("Không thể kết nối tới Marketplace. Vé của bạn không bị thay đổi.");
      toast.error("Không thể tải danh sách vé bán lại");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchListings();
  }, [sortBy]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchListings();
  };

  const handleBuy = async (listingId) => {
    if (!user) {
      toast.error("Vui lòng đăng nhập để mua vé");
      return;
    }

    setBuyingId(listingId);
    try {
      const response = await api.post(`/marketplace/listings/${listingId}/buy`);
      const status = response.data?.status || response.data?.data?.status;
      if (["PENDING_CHAIN", "PROCESSING", "PENDING_PAYMENT"].includes(status)) {
        toast.info("Giao dịch đã được tiếp nhận và đang chờ xác nhận. Không gửi lại yêu cầu.");
      } else {
        toast.success("Giao dịch mua vé thứ cấp đã hoàn tất qua Operator Escrow.");
      }
      setSelectedListing(null);
      fetchListings();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || "Giao dịch thất bại");
    } finally {
      setBuyingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="relative rounded-3xl overflow-hidden glass-card p-8 border border-emerald-500/20 glow-gradient">
        <div className="max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 text-xs font-semibold uppercase">
            <ShieldCheck className="w-3.5 h-3.5" /> Thị trường thứ cấp có kiểm soát
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-white">Official Resale Marketplace</h1>
          <p className="text-sm text-slate-300">
            Tất cả vé đều được bảo vệ bởi <strong>Smart Contract Price Cap</strong> ($\le 110\%$ giá gốc), cam kết không thổi giá, không vé giả và chuyển quyền sở hữu tự động.
          </p>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="glass-card p-4 rounded-2xl border border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4">
        <form onSubmit={handleSearchSubmit} className="flex-1 flex items-center gap-2 w-full">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Tìm theo tên sự kiện hoặc địa điểm..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-all shadow-md shadow-emerald-600/20 shrink-0"
          >
            Tìm kiếm
          </button>
        </form>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <ArrowUpDown className="w-3.5 h-3.5 text-emerald-400" />
            <span>Sắp xếp:</span>
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
          >
            <option value="newest">Mới nhất</option>
            <option value="price_asc">Giá: Thấp đến Cao</option>
            <option value="price_desc">Giá: Cao đến Thấp</option>
          </select>
        </div>
      </div>

      {/* Listings Grid */}
      {loading ? (
        <div className="text-center py-20 text-slate-400">Đang tải danh sách vé bán lại...</div>
      ) : loadError ? (
        <div className="text-center py-16 glass-card rounded-3xl p-8 border border-rose-500/20 space-y-4">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto" />
          <div>
            <h3 className="text-lg font-bold text-white">Marketplace tạm thời gián đoạn</h3>
            <p className="mt-1 text-xs text-slate-400">{loadError}</p>
          </div>
          <button onClick={fetchListings} className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold transition-colors">
            Thử tải lại
          </button>
        </div>
      ) : listings.length === 0 ? (
        <div className="text-center py-20 glass-card rounded-3xl p-8 border border-slate-800 text-slate-400 space-y-2">
          <ShoppingBag className="w-10 h-10 text-slate-600 mx-auto" />
          <h3 className="text-lg font-bold text-white">Chưa có vé nào phù hợp</h3>
          <p className="text-xs text-slate-500">Hãy thử thay đổi từ khóa tìm kiếm hoặc quay lại sau.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {listings.map((item) => {
            const multiplier = (Number(item.listing_price) / Number(item.original_price)).toFixed(2);
            return (
              <div
                key={item.id}
                className="glass-card rounded-3xl p-6 border border-slate-800 space-y-5 flex flex-col justify-between hover:border-emerald-500/40 transition-all group"
              >
                <div className="space-y-4">
                  {/* Badge & Seller */}
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                      <Tag className="w-3 h-3" /> Price Cap: {multiplier}x
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Người bán: <strong className="text-slate-300">{item.seller_name}</strong>
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-white leading-snug group-hover:text-emerald-300 transition-colors">
                    {item.event_name}
                  </h3>

                  <div className="text-xs text-slate-400">
                    Hạng vé: <strong className="text-slate-200">{item.category_name}</strong>
                  </div>

                  {/* Pricing Breakdown Card */}
                  <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 text-xs space-y-1.5">
                    <div className="flex justify-between text-slate-400">
                      <span>Giá gốc phát hành:</span>
                      <span className="line-through">{Number(item.original_price).toLocaleString("vi-VN")} VND</span>
                    </div>
                    <div className="flex justify-between font-bold text-white text-sm pt-1.5 border-t border-slate-800">
                      <span>Giá bán lại:</span>
                      <span className="text-emerald-400 font-mono text-base">
                        {Number(item.listing_price).toLocaleString("vi-VN")} VND
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => setSelectedListing(item)}
                  disabled={buyingId === item.id || (user && user.id === item.seller_user_id)}
                  className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/30 transition-all hover:scale-[1.02]"
                >
                  <ShoppingBag className="w-4 h-4" />
                  {user && user.id === item.seller_user_id
                    ? "Vé của bạn (Đang niêm yết)"
                    : "Xem chi tiết & Mua vé"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Resale Purchase Breakdown Modal */}
      {selectedListing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="glass-card max-w-md w-full p-6 md:p-8 rounded-3xl border border-emerald-500/40 shadow-2xl space-y-6 relative">
            <button
              onClick={() => setSelectedListing(null)}
              className="absolute top-5 right-5 p-2 rounded-full bg-slate-900 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1 text-center">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold mb-1">
                <ShieldCheck className="w-3.5 h-3.5" /> Operator Escrow Bảo Chứng
              </div>
              <h3 className="text-xl font-extrabold text-white">Xác nhận mua vé thứ cấp</h3>
              <p className="text-xs text-slate-400">{selectedListing.event_name}</p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 text-xs space-y-2.5">
              <div className="flex justify-between text-slate-400">
                <span>Hạng vé:</span>
                <span className="font-semibold text-white">{selectedListing.category_name}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Giá niêm yết:</span>
                <span className="font-mono text-white">
                  {Number(selectedListing.listing_price).toLocaleString("vi-VN")} VND
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Phí bảo chứng & Escrow sàn (5%):</span>
                <span className="font-mono text-emerald-400">Đã bao gồm trong giá</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Bản quyền Ban tổ chức (2.5%):</span>
                <span className="font-mono text-indigo-400">Đã bao gồm</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-800 text-sm font-bold">
                <span className="text-white">Tổng thanh toán:</span>
                <span className="text-emerald-400 font-mono">
                  {Number(selectedListing.listing_price).toLocaleString("vi-VN")} VND
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-indigo-950/40 border border-indigo-500/20 text-xs text-slate-300 flex items-start gap-2">
              <Lock className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <span>
                Sau khi thanh toán hoàn tất, quyền sở hữu RTT Token sẽ được chuyển giao tức thì sang ví của bạn qua Smart Contract Relayer.
              </span>
            </div>

            <button
              onClick={() => handleBuy(selectedListing.id)}
              disabled={buyingId === selectedListing.id}
              className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/30 transition-all hover:scale-105"
            >
              <CheckCircle2 className="w-4 h-4" />
              {buyingId === selectedListing.id ? "Đang xử lý Smart Contract..." : "Xác nhận Thanh toán & Nhận vé"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
