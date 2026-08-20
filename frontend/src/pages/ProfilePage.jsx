import React, { useEffect, useState } from "react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../context/ToastContext";
import {
  User,
  Shield,
  Wallet,
  Home,
  Users,
  Copy,
  Check,
  AlertCircle,
  Key,
  CreditCard,
  Layers,
} from "lucide-react";

export default function ProfilePage() {
  const { user } = useAuth();
  const toast = useToast();
  const [householdData, setHouseholdData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const fetchHousehold = async () => {
      try {
        const res = await api.get("/auth/household");
        setHouseholdData(res.data);
      } catch (err) {
        console.error("Failed to load household data:", err);
      } finally {
        setLoading(false);
      }
    };

    if (user) {
      fetchHousehold();
    }
  }, [user]);

  const copyAddress = () => {
    if (user?.walletAddress) {
      navigator.clipboard.writeText(user.walletAddress);
      setCopied(true);
      toast.info("Đã sao chép địa chỉ ví Gasless");
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (!user) {
    return (
      <div className="text-center py-20">
        <p className="text-slate-400">Vui lòng đăng nhập để xem thông tin tài khoản và hạn mức hộ gia đình.</p>
      </div>
    );
  }

  const quota = householdData?.quota || { maxTickets: 4, usedTickets: 0, remaining: 4 };
  const household = householdData?.household;
  const members = householdData?.members || [];

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-extrabold text-white">Hồ Sơ & Hạn Mức Định Danh</h1>
        <p className="text-sm text-slate-400">Quản lý tài khoản Identity Web2/Web3 và hạn mức mua vé theo Hộ gia đình (Household Quota).</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* User Card */}
        <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-6 md:col-span-1">
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white text-2xl font-bold shadow-xl shadow-indigo-600/30">
              {user.fullName?.charAt(0) || "U"}
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">{user.fullName}</h2>
              <span className="text-xs text-slate-400">{user.email}</span>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {user.role}
            </span>
          </div>

          <div className="space-y-3 pt-4 border-t border-slate-800/80 text-xs">
            <div className="space-y-1">
              <span className="text-slate-500 flex items-center gap-1">
                <Wallet className="w-3.5 h-3.5 text-indigo-400" /> Địa chỉ ví Custodial (Gasless):
              </span>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-300">
                <span className="truncate max-w-[170px]">{user.walletAddress || "Chưa tạo ví"}</span>
                <button onClick={copyAddress} className="text-slate-400 hover:text-white ml-1">
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-slate-400">
              <span>Account Abstraction:</span>
              <span className="text-emerald-400 font-medium">KMS Gasless Relayer</span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Phí Gas On-Chain:</span>
              <span className="text-emerald-400 font-medium">0 VND (Tài trợ 100%)</span>
            </div>
          </div>
        </div>

        {/* Household Quota & Members */}
        <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-6 md:col-span-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Home className="w-5 h-5 text-indigo-400" />
              <h3 className="font-bold text-white text-lg">Hạn Mức Hộ Gia Đình (Household Quota)</h3>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
              Tối đa {quota.maxTickets} vé / Hộ
            </span>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Áp dụng theo cơ chế phân bổ công bằng của FIFA World Cup 2026: Giới hạn tổng số lượng vé có thể mua trong cùng một hộ gia đình nhằm triệt tiêu bot gom vé và phe vé.
          </p>

          {/* Quota Progress Bar */}
          <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Đã mua trong hộ:</span>
              <strong className="text-white font-mono">{quota.usedTickets} / {quota.maxTickets} Vé</strong>
            </div>
            <div className="w-full bg-slate-800 rounded-full h-3 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  quota.remaining === 0 ? "bg-rose-500" : "bg-gradient-to-r from-indigo-500 to-emerald-500"
                }`}
                style={{ width: `${(quota.usedTickets / quota.maxTickets) * 100}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Còn lại: {quota.remaining} lượt mua</span>
              <span>{quota.remaining === 0 ? "Đã đạt giới hạn" : "Được phép mua tiếp"}</span>
            </div>
          </div>

          {/* Household Details */}
          {household ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800/80 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Tên hộ gia đình:</span>
                  <span className="text-white font-semibold">{household.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Chủ hộ (Head of Household):</span>
                  <span className="text-indigo-400 font-semibold">{household.head_name} ({household.head_email})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Địa chỉ đăng ký:</span>
                  <span className="text-slate-300">{household.address_line}, {household.city}</span>
                </div>
              </div>

              {/* Members List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-400" /> Thành viên trong hộ ({members.length})
                </h4>
                <div className="space-y-2">
                  {members.map((m) => (
                    <div key={m.id} className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-white">{m.full_name}</div>
                        <div className="text-[11px] text-slate-400">CCCD: {m.id_card_number} • {m.relationship}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        Đã xác minh
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 text-xs text-slate-400">
              Tài khoản hiện đang được tính theo hạn mức cá nhân (tối đa 4 vé/sự kiện).
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
