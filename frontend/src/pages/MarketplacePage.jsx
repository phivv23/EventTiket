import React, { useEffect, useState } from "react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { ShoppingBag, ShieldCheck, Tag, ArrowRight, CheckCircle2, AlertCircle } from "lucide-react";

export default function MarketplacePage() {
  const { user } = useAuth();
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [buyingId, setBuyingId] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const fetchListings = async () => {
    try {
      const res = await api.get("/marketplace/listings");
      setListings(res.data || []);
    } catch (err) {
      console.error("Failed to load listings:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchListings();
  }, []);

  const handleBuy = async (listingId) => {
    if (!user) {
      alert("Vui lòng đăng nhập để mua vé");
      return;
    }

    setBuyingId(listingId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.post(`/marketplace/listings/${listingId}/buy`);
      setSuccessMsg("Giao dịch mua vé thứ cấp thành công qua Operator Escrow!");
      fetchListings();
    } catch (err) {
      setErrorMsg(err.message || "Giao dịch thất bại");
    } finally {
      setBuyingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 text-xs font-semibold uppercase mb-2">
            <ShieldCheck className="w-3.5 h-3.5" /> Thị trường thứ cấp có kiểm soát
          </div>
          <h1 className="text-3xl font-extrabold text-white">Official Resale Marketplace</h1>
          <p className="text-sm text-slate-400">Tất cả vé đều tuân thủ Price Cap $\le$ 110% giá gốc và bảo mật bằng Smart Contract.</p>
        </div>
      </div>

      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Listings Grid */}
      {loading ? (
        <div className="text-center py-20 text-slate-400">Đang tải danh sách vé bán lại...</div>
      ) : listings.length === 0 ? (
        <div className="text-center py-20 glass-card rounded-2xl text-slate-400">
          Hiện tại chưa có vé nào được niêm yết bán lại trên sàn.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {listings.map((item) => {
            const multiplier = (Number(item.listing_price) / Number(item.original_price)).toFixed(2);
            return (
              <div key={item.id} className="glass-card rounded-2xl p-6 border border-slate-800 space-y-5 flex flex-col justify-between hover:border-emerald-500/40 transition-all">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                      <Tag className="w-3 h-3" /> Price Cap: {multiplier}x
                    </span>
                    <span className="text-xs text-slate-400">Người bán: {item.seller_name}</span>
                  </div>

                  <h3 className="text-lg font-bold text-white leading-snug">{item.event_name}</h3>
                  <div className="text-xs text-slate-400">Hạng vé: <strong className="text-slate-200">{item.category_name}</strong></div>
                  
                  <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-xs space-y-1">
                    <div className="flex justify-between text-slate-400">
                      <span>Giá gốc phát hành:</span>
                      <span>{Number(item.original_price).toLocaleString("vi-VN")} VND</span>
                    </div>
                    <div className="flex justify-between font-bold text-white text-sm pt-1 border-t border-slate-800">
                      <span>Giá bán lại:</span>
                      <span className="text-emerald-400">{Number(item.listing_price).toLocaleString("vi-VN")} VND</span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => handleBuy(item.id)}
                  disabled={buyingId === item.id || (user && user.id === item.seller_user_id)}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/30 transition-all"
                >
                  <ShoppingBag className="w-4 h-4" />
                  {buyingId === item.id ? "Đang xử lý Escrow..." : "Mua vé qua Operator Escrow"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
