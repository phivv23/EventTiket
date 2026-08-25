import React, { useEffect, useState } from "react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../context/ToastContext";
import {
  BarChart3,
  TrendingUp,
  DollarSign,
  Ticket,
  Users,
  ShieldCheck,
  Activity,
  Layers,
  ArrowUpRight,
  PlusCircle,
  X,
  ExternalLink,
  RefreshCw,
  Clock,
  CheckCircle2,
  Calendar,
  MapPin,
  Building2,
  Save,
  Check,
  Zap,
  Key,
  Download,
  AlertTriangle,
} from "lucide-react";

const OPERATION_LABELS = {
  PAYMENT_MISMATCH: "Sai lệch thanh toán",
  LEDGER_IMBALANCE: "Sổ cái mất cân bằng",
  FULFILLMENT_TIMEOUT: "Phát hành vé quá hạn",
  REFUND_PENDING: "Hoàn tiền chờ xử lý",
  OUTBOX_CHAIN_MISMATCH: "Outbox lệch blockchain",
  PROVIDER_TIMEOUT: "Cổng thanh toán timeout",
  RESALE_PAYMENT_MISMATCH: "Thanh toán resale sai lệch",
  RESALE_CHAIN_TIMEOUT: "Chuyển vé resale quá hạn",
  RESALE_REFUND_PENDING: "Resale chờ hoàn tiền",
  RESALE_PAYOUT_PENDING: "Resale chờ payout người bán",
};

export default function OrganizerDashboardPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [analytics, setAnalytics] = useState(null);
  const [operationalIssues, setOperationalIssues] = useState([]);
  const [resaleOperations, setResaleOperations] = useState([]);
  const [resaleInputs, setResaleInputs] = useState({});
  const [resaleActionId, setResaleActionId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeTab, setActiveTab] = useState("overview"); // "overview" | "bank"

  // Bank & PayOS Settings State
  const [bankSettings, setBankSettings] = useState({
    bankId: "MB",
    accountNumber: "0934567890",
    accountHolderName: "BAN TO CHUC VIETTICKET",
    payosClientId: "",
    payosApiKey: "",
    payosChecksumKey: "",
  });
  const [savingBank, setSavingBank] = useState(false);

  // New Event Form State
  const [eventName, setEventName] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [venueName, setVenueName] = useState("Sân Vận Động Quốc Gia Mỹ Đình, Hà Nội");
  const [bannerUrl, setBannerUrl] = useState("https://images.unsplash.com/photo-1540039155733-5bb30b53aa14?auto=format&fit=crop&w=1200&q=80");
  const [startAt, setStartAt] = useState("2026-11-20T19:30");
  const [endAt, setEndAt] = useState("2026-11-20T22:30");
  const [vipPrice, setVipPrice] = useState(1500000);
  const [vipInventory, setVipInventory] = useState(200);
  const [stdPrice, setStdPrice] = useState(800000);
  const [stdInventory, setStdInventory] = useState(800);
  const [creating, setCreating] = useState(false);
  const [exportingEventId, setExportingEventId] = useState(null);

  const fetchAnalyticsAndSettings = async () => {
    try {
      const [res, bankRes, issuesRes, resaleRes] = await Promise.all([
        api.get("/organizer/analytics"),
        api.get("/organizer/bank-settings").catch(() => ({ data: null })),
        user?.role === "ADMIN"
          ? api.get("/organizer/operations/issues").catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] }),
        user?.role === "ADMIN"
          ? api.get("/marketplace/resale-operations").catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] }),
      ]);
      setAnalytics(res.data);
      setOperationalIssues(issuesRes.data || []);
      setResaleOperations(resaleRes.data || []);
      if (bankRes.data) {
        setBankSettings({
          bankId: bankRes.data.bankId || "MB",
          accountNumber: bankRes.data.accountNumber || "",
          accountHolderName: bankRes.data.accountHolderName || "",
          payosClientId: bankRes.data.payosClientId || "",
          payosApiKey: bankRes.data.payosApiKey || "",
          payosChecksumKey: bankRes.data.payosChecksumKey || "",
        });
      }
    } catch (err) {
      console.error("Failed to load organizer data:", err);
      toast.error("Không thể tải dữ liệu ban tổ chức");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalyticsAndSettings();
  }, []);

  const handleSaveBankSettings = async (e) => {
    e.preventDefault();
    setSavingBank(true);
    try {
      await api.post("/organizer/bank-settings", bankSettings);
      toast.success("Đã lưu cấu hình tài khoản ngân hàng & Cổng PayOS thành công!");
    } catch (err) {
      toast.error("Lỗi lưu tài khoản: " + (err.response?.data?.message || err.message));
    } finally {
      setSavingBank(false);
    }
  };

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    if (!eventName.trim()) {
      toast.error("Vui lòng nhập tên sự kiện");
      return;
    }

    setCreating(true);
    try {
      await api.post("/organizer/events", {
        name: eventName,
        description: eventDesc,
        venueName,
        bannerUrl,
        startAt: new Date(startAt).toISOString(),
        endAt: new Date(endAt).toISOString(),
        categories: [
          { name: "Khán đài A (VIP)", basePrice: parseFloat(vipPrice), totalQuantity: parseInt(vipInventory, 10), hasSeatAssignment: true },
          { name: "Khán đài B (Phổ thông)", basePrice: parseFloat(stdPrice), totalQuantity: parseInt(stdInventory, 10), hasSeatAssignment: true },
        ],
      });
      toast.success("Tạo sự kiện mới thành công! Khán giả có thể xem và mua vé ngay.");
      setShowCreateModal(false);
      setEventName("");
      setEventDesc("");
      fetchAnalyticsAndSettings();
    } catch (err) {
      toast.error("Lỗi tạo sự kiện: " + (err.response?.data?.message || err.message));
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateStatus = async (eventId, newStatus) => {
    try {
      await api.patch(`/organizer/events/${eventId}/status`, { salesStatus: newStatus });
      toast.success(`Đã cập nhật trạng thái sự kiện sang: ${newStatus}`);
      fetchAnalyticsAndSettings();
    } catch (err) {
      toast.error("Lỗi cập nhật trạng thái: " + (err.response?.data?.message || err.message));
    }
  };

  const handleExportCSV = async (eventId, evtName) => {
    setExportingEventId(eventId);
    try {
      const res = await api.get(`/organizer/events/${eventId}/attendees-csv`, { responseType: "blob" });
      const blob = new Blob([res.data], { type: "text/csv;charset=utf-8;" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `Danh_sach_ve_${eventId}.csv`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      toast.success(`Đã xuất danh sách người tham dự cho sự kiện ${evtName}`);
    } catch (err) {
      toast.error("Không thể xuất file CSV: " + (err.response?.data?.message || err.message));
    } finally {
      setExportingEventId(null);
    }
  };

  const updateResaleInput = (orderId, field, value) => {
    setResaleInputs((current) => ({ ...current, [orderId]: { ...(current[orderId] || {}), [field]: value } }));
  };

  const runResaleAction = async (order, action) => {
    const input = resaleInputs[order.id] || {};
    setResaleActionId(order.id);
    try {
      if (action === "refund") {
        if (!input.providerReference || !input.reason) throw new Error("Nhập mã hoàn tiền và lý do đối soát");
        await api.post(`/marketplace/resale-orders/${order.id}/refunds`, {
          providerReference: input.providerReference, reason: input.reason,
        }, { headers: { "idempotency-key": `refund:${order.id}:${input.providerReference}` } });
        toast.success("Đã ghi nhận hoàn tiền resale và khôi phục listing.");
      } else if (action === "approve-payout") {
        await api.post(`/marketplace/resale-orders/${order.id}/payouts`, {}, {
          headers: { "idempotency-key": `payout:${order.id}` },
        });
        toast.success("Payout người bán đã được phê duyệt; chưa ghi nhận là đã trả tiền.");
      } else if (action === "complete-payout") {
        if (!input.providerReference) throw new Error("Nhập mã giao dịch payout ngân hàng");
        await api.post(`/marketplace/resale-orders/${order.id}/payouts/complete`, {
          providerReference: input.providerReference, paymentProof: input.paymentProof || undefined,
        });
        toast.success("Đã đối soát payout và ghi sổ seller payable.");
      }
      await fetchAnalyticsAndSettings();
    } catch (error) {
      toast.error(error.message || "Không thể xử lý resale operation");
    } finally { setResaleActionId(null); }
  };

  if (loading) return <div className="text-center py-24 text-slate-400">Đang tải dữ liệu Ban tổ chức...</div>;

  const fin = analytics?.financials || {};
  const funnel = analytics?.lifecycleFunnel || {};
  const events = analytics?.events || [];
  const txs = analytics?.blockchainTxs || [];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/10 text-violet-300 border border-violet-500/30 text-xs font-semibold uppercase mb-2">
            <Activity className="w-3.5 h-3.5" /> Bảng điều khiển Quản trị & Ban Tổ Chức
          </div>
          <h1 className="text-3xl font-extrabold text-white">Quản Trị Sự Kiện & Doanh Thu</h1>
          <p className="text-sm text-slate-400">Quản lý sự kiện thực tế, doanh thu vé gốc, phí bản quyền Resale và cổng thanh toán PayOS / VietQR.</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={fetchAnalyticsAndSettings}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Làm mới
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition-all hover:scale-105"
          >
            <PlusCircle className="w-4 h-4" /> Tạo sự kiện mới
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setActiveTab("overview")}
          className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all ${
            activeTab === "overview"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
              : "bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          Tổng quan & Phân tích
        </button>
        <button
          onClick={() => setActiveTab("bank")}
          className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 ${
            activeTab === "bank"
              ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
              : "bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          <Building2 className="w-3.5 h-3.5" /> Cấu hình VietQR & Cổng PayOS
        </button>
        {user?.role === "ADMIN" && (
          <button
            onClick={() => setActiveTab("operations")}
            className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === "operations"
                ? "bg-rose-600 text-white shadow-md shadow-rose-600/30"
                : "bg-slate-900 text-slate-400 hover:text-white"
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Hàng đợi vận hành ({operationalIssues.length})
          </button>
        )}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === "overview" && (
        <div className="space-y-8">
          {/* Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {/* Card 1: Primary Revenue */}
            <div className="glass-card p-5 rounded-2xl border border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
                <span>Doanh thu vé gốc (Primary)</span>
                <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-400 flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-extrabold text-white">
                {Number(fin.primaryRevenue || 0).toLocaleString("vi-VN")} <span className="text-xs font-normal text-slate-400">VND</span>
              </div>
              <div className="text-[11px] text-emerald-400 flex items-center gap-1">
                <TrendingUp className="w-3 h-3" /> Thanh toán qua PayOS / VietQR
              </div>
            </div>

            {/* Card 2: Secondary Resale Volume */}
            <div className="glass-card p-5 rounded-2xl border border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
                <span>Tổng GD Resale Thứ cấp</span>
                <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
                  <BarChart3 className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-extrabold text-emerald-400">
                {Number(fin.secondaryVolume || 0).toLocaleString("vi-VN")} <span className="text-xs font-normal text-slate-400">VND</span>
              </div>
              <div className="text-[11px] text-slate-400">
                {fin.totalSalesCount || 0} lượt giao dịch qua Operator Escrow
              </div>
            </div>

            {/* Card 3: Organizer Royalties */}
            <div className="glass-card p-5 rounded-2xl border border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
                <span>Bản quyền BTC (Royalties)</span>
                <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-extrabold text-amber-400">
                {Number(fin.organizerRoyalties || 0).toLocaleString("vi-VN")} <span className="text-xs font-normal text-slate-400">VND</span>
              </div>
              <div className="text-[11px] text-slate-400">
                2.5% tự động thu từ thị trường thứ cấp
              </div>
            </div>

            {/* Card 4: Platform Fees */}
            <div className="glass-card p-5 rounded-2xl border border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
                <span>Phí sàn nền tảng (5%)</span>
                <div className="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-400 flex items-center justify-center">
                  <Layers className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-extrabold text-violet-400">
                {Number(fin.platformFees || 0).toLocaleString("vi-VN")} <span className="text-xs font-normal text-slate-400">VND</span>
              </div>
              <div className="text-[11px] text-slate-400">
                Tái đầu tư vận hành Relayer Gas Station
              </div>
            </div>
          </div>

          {/* Ticket Lifecycle Funnel */}
          <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-white text-lg">Phễu chuyển đổi vòng đời vé (FIFA 3-Tier Lifecycle)</h3>
                <p className="text-xs text-slate-400">Theo dõi tiến độ từ RTB $\rightarrow$ RTT $\rightarrow$ Final Ticket $\rightarrow$ Check-in Cổng</p>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Tỉ lệ vào cổng: {funnel.checkinRate || 0}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
                <span className="text-xs font-semibold text-amber-400 uppercase tracking-wider">1. RTB Đã Phát Hành</span>
                <div className="text-3xl font-extrabold text-white">{funnel.rtbMinted}</div>
                <p className="text-[11px] text-slate-500">Quyền mua ban đầu (On-chain NFT)</p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
                <span className="text-xs font-semibold text-violet-400 uppercase tracking-wider">2. RTT Đã Chuyển Đổi</span>
                <div className="text-3xl font-extrabold text-white">{funnel.rttConverted}</div>
                <p className="text-[11px] text-slate-500">Quyền nhận vé chốt hạng (RTB đã Burn)</p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
                <span className="text-xs font-semibold text-indigo-400 uppercase tracking-wider">3. Final Tickets Đã Gán Tên</span>
                <div className="text-3xl font-extrabold text-white">{funnel.ticketsIssued}</div>
                <p className="text-[11px] text-slate-500">Đã định danh CCCD và tạo mã Hash</p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
                <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">4. Vé Đã Quét Cổng (Used)</span>
                <div className="text-3xl font-extrabold text-emerald-400">{funnel.ticketsUsed}</div>
                <p className="text-[11px] text-slate-500">Xác thực Dynamic QR thành công</p>
              </div>
            </div>
          </div>

          {/* Events Breakdown & Blockchain Transaction Audit Trail */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Left: Event List */}
            <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-4">
              <h3 className="font-bold text-white text-lg flex items-center gap-2">
                <Calendar className="w-5 h-5 text-indigo-400" /> Danh sách sự kiện quản lý ({events.length})
              </h3>

              <div className="space-y-3">
                {events.length === 0 ? (
                  <div className="text-center py-16 text-xs text-slate-500 space-y-2">
                    <p>Chưa có sự kiện nào được tạo.</p>
                    <button
                      onClick={() => setShowCreateModal(true)}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs"
                    >
                      + Bấm vào đây để tạo sự kiện đầu tiên
                    </button>
                  </div>
                ) : (
                  events.map((evt) => (
                    <div key={evt.id} className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-bold text-white text-sm truncate">{evt.name}</h4>
                        <select
                          value={evt.sales_status}
                          onChange={(e) => handleUpdateStatus(evt.id, e.target.value)}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 focus:outline-none cursor-pointer"
                        >
                          <option value="GENERAL_SALE" className="bg-slate-900 text-white">MỞ BÁN (GENERAL_SALE)</option>
                          <option value="PRESALE" className="bg-slate-900 text-white">BÁN SỚM (PRESALE)</option>
                          <option value="PAUSED" className="bg-slate-900 text-white">TẠM DỪNG (PAUSED)</option>
                          <option value="SOLD_OUT" className="bg-slate-900 text-white">HẾT VÉ (SOLD_OUT)</option>
                        </select>
                      </div>
                      <div className="text-xs text-slate-400 flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-emerald-400" /> {evt.venue_name} • {new Date(evt.start_at).toLocaleDateString("vi-VN")}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-800/80">
                        <div className="text-slate-400">
                          Vé đã gán tên: <strong className="text-slate-200">{evt.tickets_issued}</strong>
                        </div>
                        <div className="text-slate-400 text-right">
                          Đã vào cổng: <strong className="text-emerald-400">{evt.tickets_checked_in}</strong>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-800/80 flex justify-end">
                        <button
                          onClick={() => handleExportCSV(evt.id, evt.name)}
                          disabled={exportingEventId === evt.id}
                          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 border border-slate-700 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-400" />
                          {exportingEventId === evt.id ? "Đang xuất..." : "Xuất Danh Sách Khách (CSV)"}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Right: Blockchain Audit Trail */}
            <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-white text-lg flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-400" /> Nhật ký Blockchain On-Chain
                </h3>
                <span className="text-xs text-slate-500 font-mono">Chain ID: 31337</span>
              </div>

              <div className="space-y-2 overflow-y-auto max-h-[380px] pr-1">
                {txs.length === 0 ? (
                  <div className="text-center py-12 text-xs text-slate-500">Chưa có giao dịch on-chain nào được ghi nhận.</div>
                ) : (
                  txs.map((tx) => (
                    <div key={tx.id} className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-200 font-mono text-[11px]">{tx.action_type}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300">
                          {tx.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                        <span className="truncate max-w-[200px] text-indigo-400">{tx.tx_hash}</span>
                        <span>{new Date(tx.created_at).toLocaleTimeString("vi-VN")}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BANK & PAYOS SETTINGS */}
      {activeTab === "bank" && (
        <div className="max-w-2xl glass-card p-8 rounded-3xl border border-slate-800 space-y-6">
          <div className="space-y-1">
            <h3 className="text-xl font-bold text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-indigo-400" /> Cấu Hình Nhận Tiền Bán Vé (VietQR & PayOS)
            </h3>
            <p className="text-xs text-slate-400">
              Thiết lập tài khoản ngân hàng thụ hưởng và khóa API PayOS để tự động xác nhận giao dịch trong 1 giây.
            </p>
          </div>

          <form onSubmit={handleSaveBankSettings} className="space-y-5 text-xs">
            {/* Section 1: Bank Details */}
            <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-4">
              <h4 className="font-bold text-indigo-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Building2 className="w-4 h-4" /> 1. Tài Khoản Ngân Hàng Nhận Tiền Trực Tiếp (VietQR)
              </h4>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Ngân hàng thụ hưởng:</label>
                <select
                  value={bankSettings.bankId}
                  onChange={(e) => setBankSettings({ ...bankSettings, bankId: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white font-semibold outline-none focus:border-indigo-500"
                >
                  <option value="MB">MB Bank - Ngân Hàng TMCP Quân Đội</option>
                  <option value="VCB">Vietcombank - Ngân Hàng TMCP Ngoại Thương</option>
                  <option value="TCB">Techcombank - Ngân Hàng Kỹ Thương Việt Nam</option>
                  <option value="ACB">ACB - Ngân Hàng Á Châu</option>
                  <option value="BIDV">BIDV - Ngân Hàng Đầu Tư và Phát Triển</option>
                  <option value="ICB">VietinBank - Ngân Hàng Công Thương</option>
                  <option value="VPB">VPBank - Ngân Hàng Việt Nam Thịnh Vượng</option>
                  <option value="TPB">TPBank - Ngân Hàng Tiên Phong</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Số tài khoản ngân hàng (STK):</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: 0934567890"
                  value={bankSettings.accountNumber}
                  onChange={(e) => setBankSettings({ ...bankSettings, accountNumber: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Tên chủ tài khoản (In hoa không dấu):</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: CONG TY TNHH AM NHAC VIET"
                  value={bankSettings.accountHolderName}
                  onChange={(e) => setBankSettings({ ...bankSettings, accountHolderName: e.target.value.toUpperCase() })}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white font-bold outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Section 2: PayOS Credentials */}
            <div className="p-4 rounded-2xl bg-indigo-950/20 border border-indigo-500/20 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-violet-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-violet-400" /> 2. Cổng Thanh Toán Tự Động PayOS (Tùy chọn)
                </h4>
                <a
                  href="https://payos.vn"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  Lấy API Key trên PayOS.vn <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">PayOS Client ID:</label>
                <input
                  type="text"
                  placeholder="Ví dụ: 8e5f2a1b-3c4d-4e5f-..."
                  value={bankSettings.payosClientId}
                  onChange={(e) => setBankSettings({ ...bankSettings, payosClientId: e.target.value })}
                  className="w-full px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">PayOS API Key:</label>
                <input
                  type="password"
                  placeholder="Nhập API Key từ PayOS Dashboard"
                  value={bankSettings.payosApiKey}
                  onChange={(e) => setBankSettings({ ...bankSettings, payosApiKey: e.target.value })}
                  className="w-full px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">PayOS Checksum Key:</label>
                <input
                  type="password"
                  placeholder="Nhập Checksum Key để xác thực chữ ký Webhook"
                  value={bankSettings.payosChecksumKey}
                  onChange={(e) => setBankSettings({ ...bankSettings, payosChecksumKey: e.target.value })}
                  className="w-full px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingBank}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition-all hover:scale-105"
            >
              <Save className="w-4 h-4" />
              {savingBank ? "Đang lưu cấu hình..." : "Lưu cấu hình nhận tiền"}
            </button>
          </form>
        </div>
      )}

      {activeTab === "operations" && user?.role === "ADMIN" && (
        <div className="space-y-4">
          <div className="glass-card p-6 rounded-3xl border border-slate-800">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" /> Hàng đợi đối soát M2–M5
            </h3>
            <p className="mt-1 text-xs text-slate-400">Các sai lệch được reconciliation phát hiện tự động; không tự sửa hoặc ghi đè giao dịch tài chính.</p>
          </div>
          {operationalIssues.length === 0 ? (
            <div className="glass-card p-8 rounded-3xl border border-emerald-500/20 text-center text-sm text-emerald-300">
              Không có sai lệch đang mở.
            </div>
          ) : (
            <div className="grid gap-3">
              {operationalIssues.map((issue) => (
                <div key={issue.id} className="glass-card p-4 rounded-2xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${issue.severity === "CRITICAL" ? "bg-rose-500/15 text-rose-300" : "bg-amber-500/15 text-amber-300"}`}>
                        {issue.severity}
                      </span>
                      <strong className="text-sm text-white">{OPERATION_LABELS[issue.issue_type] || issue.issue_type}</strong>
                    </div>
                    <p className="mt-1 text-xs text-slate-400 font-mono">{issue.entity_type}: {issue.entity_id}</p>
                  </div>
                  <span className="text-[11px] text-slate-500">{new Date(issue.detected_at).toLocaleString("vi-VN")}</span>
                </div>
              ))}
            </div>
          )}

          <div className="glass-card p-6 rounded-3xl border border-indigo-500/20 space-y-3">
            <h3 className="text-lg font-bold text-white">Escrow, refund & seller payout M5</h3>
            <p className="text-xs text-slate-400">Chỉ nhập mã provider sau khi đã kiểm tra PayOS/ngân hàng. Payout chỉ xuất hiện sau chain settlement.</p>
            {resaleOperations.length === 0 ? (
              <p className="py-4 text-sm text-emerald-300">Không có resale operation cần xử lý.</p>
            ) : resaleOperations.map((order) => {
              const input = resaleInputs[order.id] || {};
              return (
                <div key={order.id} className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex flex-wrap justify-between gap-2 text-xs">
                    <div><strong className="text-white">{order.eventName}</strong><div className="font-mono text-slate-500">{order.orderCode}</div></div>
                    <div className="text-right"><span className="text-amber-300">{order.status}</span><div className="text-slate-400">Payout: {order.payoutStatus}</div></div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input value={input.providerReference || ""} onChange={(e) => updateResaleInput(order.id, "providerReference", e.target.value)} placeholder="Mã provider / ngân hàng" className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs" />
                    <input value={input.reason || ""} onChange={(e) => updateResaleInput(order.id, "reason", e.target.value)} placeholder="Lý do refund / ghi chú" className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {order.status === "REFUND_PENDING" && <button disabled={resaleActionId === order.id} onClick={() => runResaleAction(order, "refund")} className="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold">Xác nhận đã hoàn tiền</button>}
                    {order.status === "SETTLED" && order.payoutStatus === "ELIGIBLE" && <button disabled={resaleActionId === order.id} onClick={() => runResaleAction(order, "approve-payout")} className="px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold">Phê duyệt payout</button>}
                    {order.status === "SETTLED" && order.payoutStatus === "APPROVED" && <button disabled={resaleActionId === order.id} onClick={() => runResaleAction(order, "complete-payout")} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Xác nhận payout đã trả</button>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CREATE EVENT MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-card w-full max-w-lg p-6 rounded-3xl border border-slate-800 space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Tạo Sự Kiện Mới & Thiết Lập Vé</h3>
              <button onClick={() => setShowCreateModal(false)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateEvent} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Tên sự kiện thực tế:</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Đại Nhạc Hội Monsoon Music Festival 2026"
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Địa điểm tổ chức:</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Trung Tâm Hội Nghị Quốc Gia, Hà Nội"
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Mô tả sự kiện:</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Mô tả sự kiện và quyền lợi vé..."
                  value={eventDesc}
                  onChange={(e) => setEventDesc(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-300">Thời gian bắt đầu:</label>
                  <input
                    type="datetime-local"
                    required
                    value={startAt}
                    onChange={(e) => setStartAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-300">Thời gian kết thúc:</label>
                  <input
                    type="datetime-local"
                    required
                    value={endAt}
                    onChange={(e) => setEndAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono"
                  />
                </div>
              </div>

              {/* Categories */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                  <div className="font-semibold text-indigo-300">Hạng Khán đài A (VIP):</div>
                  <div>
                    <label className="text-[11px] text-slate-500">Giá vé (VND):</label>
                    <input
                      type="number"
                      value={vipPrice}
                      onChange={(e) => setVipPrice(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-slate-800 text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">Số lượng vé:</label>
                    <input
                      type="number"
                      value={vipInventory}
                      onChange={(e) => setVipInventory(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-slate-800 text-white"
                    />
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                  <div className="font-semibold text-slate-300">Hạng Khán đài B (Thường):</div>
                  <div>
                    <label className="text-[11px] text-slate-500">Giá vé (VND):</label>
                    <input
                      type="number"
                      value={stdPrice}
                      onChange={(e) => setStdPrice(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-slate-800 text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">Số lượng vé:</label>
                    <input
                      type="number"
                      value={stdInventory}
                      onChange={(e) => setStdInventory(e.target.value)}
                      className="w-full px-2 py-1 rounded bg-slate-800 text-white"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/30 hover:scale-[1.02]"
              >
                {creating ? "Đang tạo sự kiện & Sơ đồ ghế..." : "Phát hành sự kiện lên sàn"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
