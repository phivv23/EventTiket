import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../context/ToastContext";
import { QRCodeSVG } from "qrcode.react";
import {
  Ticket,
  ArrowRightLeft,
  UserCheck,
  QrCode,
  RefreshCw,
  X,
  ShieldAlert,
  CheckCircle2,
  Send,
  ShoppingBag,
  Tag,
  DollarSign,
  Info,
  Copy,
  Check,
  Printer,
  FileText,
} from "lucide-react";

const listingStatusMeta = {
  ACTIVE: { label: "Đang niêm yết", style: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  PENDING_CHAIN: { label: "Đang xác nhận blockchain", style: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  PENDING_PAYMENT: { label: "Đang chờ thanh toán", style: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  SOLD: { label: "Đã bán", style: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30" },
  FAILED: { label: "Xử lý thất bại", style: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
  CANCELLED: { label: "Đã hủy", style: "bg-slate-800 text-slate-400 border-slate-700" },
  EXPIRED: { label: "Đã hết hạn", style: "bg-slate-800 text-slate-400 border-slate-700" },
};

function ListingStatus({ status }) {
  const meta = listingStatusMeta[status] || { label: status || "Chưa xác định", style: "bg-slate-800 text-slate-400 border-slate-700" };
  return <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${meta.style}`}>{meta.label}</span>;
}

export default function MyTicketsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState({ rtbs: [], rtts: [], tickets: [] });
  const [myListings, setMyListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("tickets"); // "tickets" | "rtts" | "rtbs" | "listings"

  // Conversion / Attendee assignment state
  const [selectedRtt, setSelectedRtt] = useState(null);
  const [attendeeName, setAttendeeName] = useState("");
  const [attendeeIdCard, setAttendeeIdCard] = useState("");
  const [attendeeConsent, setAttendeeConsent] = useState(false);

  // P2P Transfer State
  const [transferModalRtt, setTransferModalRtt] = useState(null);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [transferring, setTransferring] = useState(false);

  // Marketplace Listing State
  const [listingModalRtt, setListingModalRtt] = useState(null);
  const [listingPrice, setListingPrice] = useState("");
  const [listingSubmitting, setListingSubmitting] = useState(false);

  // Dynamic QR Modal state
  const [qrModalTicket, setQrModalTicket] = useState(null);
  const [qrPayload, setQrPayload] = useState(null);
  const [qrCountdown, setQrCountdown] = useState(15);
  const [copiedPayload, setCopiedPayload] = useState(false);

  // E-Ticket Print Modal State
  const [printModalTicket, setPrintModalTicket] = useState(null);

  const fetchMyTickets = async () => {
    try {
      const [ticketsRes, listingsRes] = await Promise.all([
        api.get("/tickets/my-tickets"),
        api.get("/marketplace/my-listings").catch(() => ({ data: [] })),
      ]);
      setData(ticketsRes.data || { rtbs: [], rtts: [], tickets: [] });
      setMyListings(listingsRes.data || []);
    } catch (err) {
      console.error("Failed to load tickets:", err);
      toast.error("Không thể tải danh sách vé");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyTickets();
  }, []);

  // Convert RTB -> RTT
  const handleConvertRTB = async (rtbId) => {
    try {
      await api.post(`/tickets/rtb/${rtbId}/convert`);
      toast.success("Chuyển đổi RTB sang RTT thành công! (RTB đã được Burn trên Blockchain)");
      fetchMyTickets();
      setActiveTab("rtts");
    } catch (err) {
      toast.error("Lỗi chuyển đổi: " + (err.response?.data?.message || err.message));
    }
  };

  // Assign Attendee -> Final Ticket
  const handleAssignAttendee = async (e) => {
    e.preventDefault();
    if (!attendeeName.trim() || !attendeeIdCard.trim()) {
      toast.warning("Vui lòng điền họ tên và số CCCD người đi");
      return;
    }
    if (!attendeeConsent) {
      toast.warning("Bạn cần xác nhận đồng ý xử lý dữ liệu định danh");
      return;
    }

    try {
      await api.post(`/tickets/rtt/${selectedRtt.id}/assign`, {
        attendeeName,
        attendeeIdCard,
      });
      toast.success("Định danh người tham dự thành công! Vé Final Ticket đã được kích hoạt.");
      setSelectedRtt(null);
      setAttendeeName("");
      setAttendeeIdCard("");
      setAttendeeConsent(false);
      fetchMyTickets();
      setActiveTab("tickets");
    } catch (err) {
      toast.error("Lỗi định danh vé: " + (err.response?.data?.message || err.message));
    }
  };

  // P2P Transfer RTT
  const handleP2PTransfer = async (e) => {
    e.preventDefault();
    if (!recipientEmail && !recipientAddress) {
      toast.warning("Vui lòng nhập email hoặc địa chỉ ví người nhận");
      return;
    }

    setTransferring(true);
    try {
      await api.post(`/tickets/rtt/${transferModalRtt.id}/transfer`, {
        recipientEmail: recipientEmail || undefined,
        recipientAddress: recipientAddress || undefined,
      });
      toast.success("Chuyển nhượng vé P2P thành công tới người nhận!");
      setTransferModalRtt(null);
      setRecipientEmail("");
      setRecipientAddress("");
      fetchMyTickets();
    } catch (err) {
      toast.error("Lỗi chuyển nhượng: " + (err.response?.data?.message || err.message));
    } finally {
      setTransferring(false);
    }
  };

  // List RTT on Marketplace
  const handleCreateListing = async (e) => {
    e.preventDefault();
    const priceNum = parseFloat(listingPrice);
    if (!priceNum || priceNum <= 0) {
      toast.warning("Vui lòng nhập giá bán hợp lệ");
      return;
    }

    setListingSubmitting(true);
    try {
      await api.post("/marketplace/list", {
        assetType: "RTT",
        assetId: listingModalRtt.id,
        listingPrice: priceNum,
      });
      toast.success("Đăng bán vé lên sàn thành công! RTT đã được khóa ký quỹ (Operator Escrow).");
      setListingModalRtt(null);
      setListingPrice("");
      fetchMyTickets();
      setActiveTab("listings");
    } catch (err) {
      toast.error("Lỗi đăng bán vé: " + (err.response?.data?.message || err.message));
    } finally {
      setListingSubmitting(false);
    }
  };

  // Cancel Listing
  const handleCancelListing = async (listingId) => {
    try {
      await api.post(`/marketplace/listings/${listingId}/cancel`);
      toast.success("Đã hủy niêm yết thành công. RTT đã mở khóa trở lại ví của bạn!");
      fetchMyTickets();
    } catch (err) {
      toast.error("Lỗi hủy niêm yết: " + (err.response?.data?.message || err.message));
    }
  };

  // Fetch Dynamic QR & auto refresh
  const openQRModal = async (ticket) => {
    setQrModalTicket(ticket);
    try {
      const res = await api.get(`/tickets/${ticket.id}/dynamic-qr`);
      setQrPayload(res.data);
      setQrCountdown(res.data.expiresIn || 15);
    } catch (err) {
      toast.error("Lỗi tạo QR: " + (err.response?.data?.message || err.message));
    }
  };

  useEffect(() => {
    let timer;
    if (qrModalTicket) {
      timer = setInterval(async () => {
        setQrCountdown((prev) => {
          if (prev <= 1) {
            api.get(`/tickets/${qrModalTicket.id}/dynamic-qr`).then((res) => {
              setQrPayload(res.data);
            });
            return 15;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [qrModalTicket]);

  const copyQRPayload = () => {
    if (qrPayload?.qrString) {
      navigator.clipboard.writeText(qrPayload.qrString);
      setCopiedPayload(true);
      toast.info("Đã sao chép chuỗi mã hóa Dynamic QR để quét kiểm tra");
      setTimeout(() => setCopiedPayload(false), 2000);
    }
  };

  if (loading) return <div className="text-center py-20 text-slate-400">Đang đồng bộ vé từ Database và Blockchain...</div>;

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white">Ví Vé Thông Minh Của Tôi</h1>
          <p className="text-sm text-slate-400">Quản lý vòng đời tài sản: RTB $\rightarrow$ RTT $\rightarrow$ Final Ticket & Chợ Resale</p>
        </div>
        <button
          onClick={fetchMyTickets}
          className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold flex items-center gap-2 border border-slate-800 w-max transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Làm mới dữ liệu
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setActiveTab("tickets")}
          className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all ${
            activeTab === "tickets"
              ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/30"
              : "bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          <Ticket className="w-4 h-4" /> Final Tickets ({data.tickets.length})
        </button>
        <button
          onClick={() => setActiveTab("rtts")}
          className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all ${
            activeTab === "rtts"
              ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/30"
              : "bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          <UserCheck className="w-4 h-4" /> RTT Quyền Nhận Vé ({data.rtts.length})
        </button>
        <button
          onClick={() => setActiveTab("rtbs")}
          className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all ${
            activeTab === "rtbs"
              ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/30"
              : "bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          <ArrowRightLeft className="w-4 h-4" /> RTB Quyền Mua ({data.rtbs.length})
        </button>
        <button
          onClick={() => setActiveTab("listings")}
          className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all ${
            activeTab === "listings"
              ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/30"
              : "bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          <Tag className="w-4 h-4" /> Vé Đang Đăng Bán ({myListings.length})
        </button>
      </div>

      {/* TAB 1: FINAL TICKETS */}
      {activeTab === "tickets" && (
        <div className="space-y-4">
          {data.tickets.length === 0 ? (
            <div className="text-center py-16 glass-card rounded-3xl text-slate-400 space-y-2">
              <Ticket className="w-10 h-10 text-slate-600 mx-auto" />
              <p>Bạn chưa có vé Final Ticket nào.</p>
              <p className="text-xs text-slate-500">Hãy chọn tab RTT và thực hiện "Gán người tham dự" để phát hành vé vào cổng.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {data.tickets.map((ticket) => (
                <div key={ticket.id} className="glass-card rounded-3xl p-6 border border-slate-800 space-y-4 flex flex-col justify-between hover:border-indigo-500/50 transition-all shadow-xl">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-indigo-400 font-bold px-2 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20">
                        {ticket.ticket_code}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        ticket.status === "ACTIVE"
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                          : "bg-slate-800 text-slate-400"
                      }`}>
                        {ticket.status === "ACTIVE" ? "🟢 HỢP LỆ VÀO CỔNG" : " ĐÃ SỬ DỤNG"}
                      </span>
                    </div>

                    <h3 className="text-lg font-bold text-white">{ticket.event_name}</h3>
                    
                    <div className="p-3 rounded-2xl bg-slate-900 border border-slate-800/80 text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Người tham dự:</span>
                        <strong className="text-white">{ticket.attendee_name}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Số CCCD:</span>
                        <span className="text-slate-300 font-mono">{ticket.attendee_id_card}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-400 truncate max-w-[150px]">{ticket.venue_name}</span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setPrintModalTicket(ticket)}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 font-semibold text-xs flex items-center gap-1.5 transition-all"
                        title="In vé điện tử / Tải file PDF"
                      >
                        <Printer className="w-3.5 h-3.5 text-indigo-400" /> In vé PDF
                      </button>
                      {ticket.status === "ACTIVE" ? (
                        <button
                          onClick={() => openQRModal(ticket)}
                          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center gap-1.5 shadow-md shadow-indigo-600/30 transition-all"
                        >
                          <QrCode className="w-3.5 h-3.5" /> Mở Dynamic QR
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500 italic">Đã check-in</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RTT TICKETS */}
      {activeTab === "rtts" && (
        <div className="space-y-4">
          {data.rtts.length === 0 ? (
            <div className="text-center py-16 glass-card rounded-3xl text-slate-400 space-y-2">
              <UserCheck className="w-10 h-10 text-slate-600 mx-auto" />
              <p>Chưa có RTT nào trong ví.</p>
              <p className="text-xs text-slate-500">Chuyển đổi RTB sang RTT tại tab RTB trước.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {data.rtts.map((rtt) => (
                <div key={rtt.id} className="glass-card rounded-3xl p-6 border border-slate-800 space-y-4 flex flex-col justify-between shadow-xl">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300 border border-violet-500/30">
                        RTT Right-to-Ticket
                      </span>
                      <span className="text-xs text-indigo-400 font-semibold">{rtt.category_name}</span>
                    </div>

                    <h3 className="text-lg font-bold text-white">{rtt.event_name}</h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Bạn đang sở hữu quyền nhận vé chính thức. Bạn có thể định danh CCCD để lấy vé vào cổng, chuyển nhượng P2P cho bạn bè, hoặc đăng bán lại trên Marketplace.
                    </p>
                  </div>

                  <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-end gap-2">
                    <button
                      onClick={() => {
                        setTransferModalRtt(rtt);
                        setRecipientEmail("");
                        setRecipientAddress("");
                      }}
                      className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 font-semibold text-xs flex items-center gap-1.5 transition-all"
                      title="Chuyển nhượng P2P"
                    >
                      <Send className="w-3.5 h-3.5 text-indigo-400" /> Tặng / Chuyển
                    </button>

                    <button
                      onClick={() => {
                        setListingModalRtt(rtt);
                        setListingPrice("");
                      }}
                      className="px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-semibold text-xs flex items-center gap-1.5 transition-all"
                      title="Đăng bán Resale"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" /> Bán lại
                    </button>

                    <button
                      onClick={() => setSelectedRtt(rtt)}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center gap-1.5 shadow-md shadow-indigo-600/30 transition-all"
                    >
                      <UserCheck className="w-3.5 h-3.5" /> Gán tên
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: RTB TOKENS */}
      {activeTab === "rtbs" && (
        <div className="space-y-4">
          {data.rtbs.length === 0 ? (
            <div className="text-center py-16 glass-card rounded-3xl text-slate-400 space-y-2">
              <ArrowRightLeft className="w-10 h-10 text-slate-600 mx-auto" />
              <p>Bạn chưa có quyền mua RTB nào.</p>
              <p className="text-xs text-slate-500">Khám phá các sự kiện để đặt mua quyền mua vé gốc.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {data.rtbs.map((rtb) => (
                <div key={rtb.id} className="glass-card rounded-3xl p-6 border border-slate-800 space-y-4 flex flex-col justify-between shadow-xl">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        RTB Right-to-Buy
                      </span>
                      <span className="text-xs text-slate-400">Giá gốc: {Number(rtb.original_price).toLocaleString("vi-VN")} VND</span>
                    </div>

                    <h3 className="text-lg font-bold text-white">{rtb.event_name}</h3>
                    <p className="text-xs text-slate-400">
                      Hạng vé: <strong className="text-slate-200">{rtb.category_name}</strong> • Token ID: <span className="font-mono text-indigo-400">#{rtb.token_id || "Minted"}</span>
                    </p>
                  </div>

                  <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 font-mono truncate max-w-[150px]">
                      TX: {rtb.mint_tx_hash || "Confirmed"}
                    </span>
                    <button
                      onClick={() => handleConvertRTB(rtb.id)}
                      className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs flex items-center gap-1.5 shadow-md shadow-violet-600/30 transition-all"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" /> Chuyển đổi sang RTT
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: MY LISTINGS */}
      {activeTab === "listings" && (
        <div className="space-y-4">
          {myListings.length === 0 ? (
            <div className="text-center py-16 glass-card rounded-3xl text-slate-400 space-y-2">
              <Tag className="w-10 h-10 text-slate-600 mx-auto" />
              <p>Bạn chưa có vé nào đang niêm yết bán lại trên sàn.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {myListings.map((lst) => (
                <div key={lst.id} className="glass-card rounded-3xl p-6 border border-slate-800 space-y-4 flex flex-col justify-between shadow-xl">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <ListingStatus status={lst.status} />
                      <span className="text-xs text-slate-400">Phí sàn: {Number(lst.fee_amount).toLocaleString("vi-VN")} VND</span>
                    </div>

                    <h3 className="text-lg font-bold text-white">{lst.event_name}</h3>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-400">Hạng: {lst.category_name}</span>
                      <span className="text-emerald-400 font-extrabold text-base">
                        {Number(lst.listing_price).toLocaleString("vi-VN")} VND
                      </span>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">Ký quỹ Operator Escrow</span>
                    {lst.status === "ACTIVE" && (
                      <button
                        onClick={() => handleCancelListing(lst.id)}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 font-semibold text-xs transition-all"
                      >
                        Hủy niêm yết
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ASSIGN ATTENDEE MODAL */}
      {selectedRtt && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-card w-full max-w-md p-6 rounded-3xl border border-slate-800 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Định danh người tham dự</h3>
              <button onClick={() => setSelectedRtt(null)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAssignAttendee} className="space-y-4">
              <div className="space-y-1 text-xs">
                <label className="font-semibold text-slate-300">Họ và tên người đi:</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Nguyễn Văn An"
                  value={attendeeName}
                  onChange={(e) => setAttendeeName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-sm focus:border-indigo-500 outline-none"
                />
              </div>

              <div className="space-y-1 text-xs">
                <label className="font-semibold text-slate-300">Số Căn cước công dân (CCCD):</label>
                <input
                  type="text"
                  required
                  placeholder="12 chữ số CCCD"
                  value={attendeeIdCard}
                  onChange={(e) => setAttendeeIdCard(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-sm focus:border-indigo-500 outline-none font-mono"
                />
              </div>

              <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Thông tin người tham dự sẽ được băm mã hash on-chain và đối chiếu tại cổng soát vé.</span>
              </div>

              <label className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attendeeConsent}
                  onChange={(e) => setAttendeeConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-indigo-500"
                  required
                />
                <span>
                  Tôi xác nhận đã có sự đồng ý của người tham dự và chấp thuận việc xử lý CCCD theo{" "}
                  <Link to="/privacy" target="_blank" className="font-semibold text-indigo-300 hover:text-indigo-200 underline underline-offset-2">
                    Chính sách quyền riêng tư
                  </Link>.
                </span>
              </label>

              <button
                type="submit"
                disabled={!attendeeConsent}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/30"
              >
                Xác nhận & Phát hành Final Ticket
              </button>
            </form>
          </div>
        </div>
      )}

      {/* P2P TRANSFER MODAL */}
      {transferModalRtt && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-card w-full max-w-md p-6 rounded-3xl border border-slate-800 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Send className="w-5 h-5 text-indigo-400" /> Tặng / Chuyển nhượng P2P
              </h3>
              <button onClick={() => setTransferModalRtt(null)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleP2PTransfer} className="space-y-4 text-xs">
              <p className="text-slate-400 leading-relaxed">
                Chuyển quyền sở hữu RTT cho bạn bè hoặc người thân. Người nhận sẽ toàn quyền gán tên người đi hoặc sử dụng vé.
              </p>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Email người nhận (ưu tiên):</label>
                <input
                  type="email"
                  placeholder="Ví dụ: tran.binh@gmail.com"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-sm focus:border-indigo-500 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Hoặc Địa chỉ ví (Wallet Address):</label>
                <input
                  type="text"
                  placeholder="0x..."
                  value={recipientAddress}
                  onChange={(e) => setRecipientAddress(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs focus:border-indigo-500 outline-none font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={transferring}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/30"
              >
                {transferring ? "Đang chuyển quyền sở hữu..." : "Xác nhận chuyển nhượng"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MARKETPLACE LISTING MODAL */}
      {listingModalRtt && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-card w-full max-w-md p-6 rounded-3xl border border-slate-800 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-emerald-400" /> Đăng bán vé trên Marketplace
              </h3>
              <button onClick={() => setListingModalRtt(null)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateListing} className="space-y-4 text-xs">
              <div className="p-3 rounded-2xl bg-indigo-950/30 border border-indigo-500/20 space-y-1">
                <div className="text-indigo-300 font-bold">Chính sách bảo vệ người mua (Price Cap):</div>
                <p className="text-slate-400 leading-relaxed">
                  Giá niêm yết không được vượt quá <strong>110%</strong> giá vé gốc ({listingModalRtt.category_name}).
                </p>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Giá bán mong muốn (VND):</label>
                <input
                  type="number"
                  required
                  placeholder="Ví dụ: 850000"
                  value={listingPrice}
                  onChange={(e) => setListingPrice(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-base font-bold focus:border-indigo-500 outline-none"
                />
              </div>

              {listingPrice && (
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                  <div className="flex justify-between text-slate-400">
                    <span>Phí sàn nền tảng (5%):</span>
                    <span>{(parseFloat(listingPrice) * 0.05).toLocaleString("vi-VN")} VND</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Bản quyền Ban tổ chức (2.5%):</span>
                    <span>{(parseFloat(listingPrice) * 0.025).toLocaleString("vi-VN")} VND</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-800 font-bold text-emerald-400">
                    <span>Thực nhận về ví (VND):</span>
                    <span>{(parseFloat(listingPrice) * 0.925).toLocaleString("vi-VN")} VND</span>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={listingSubmitting}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-lg shadow-emerald-600/30"
              >
                {listingSubmitting ? "Đang ký quỹ & niêm yết..." : "Xác nhận niêm yết trên sàn"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* DYNAMIC QR MODAL */}
      {qrModalTicket && qrPayload && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-card w-full max-w-sm p-6 rounded-3xl border border-indigo-500/30 text-center space-y-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-indigo-400 font-mono">{qrModalTicket.ticket_code}</span>
              <button onClick={() => setQrModalTicket(null)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-white">{qrModalTicket.event_name}</h3>
              <p className="text-xs text-slate-300">Khách: <strong className="text-white">{qrModalTicket.attendee_name}</strong></p>
            </div>

            {/* QR View */}
            <div className="p-4 bg-white rounded-2xl inline-block shadow-2xl shadow-indigo-500/20">
              <QRCodeSVG value={qrPayload.qrString} size={200} level="H" />
            </div>

            {/* Countdown Rotating Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Mã xoay vòng chống Replay:</span>
                <span className="font-bold text-amber-400 font-mono">{qrCountdown}s</span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 to-amber-400 transition-all duration-1000"
                  style={{ width: `${(qrCountdown / 15) * 100}%` }}
                />
              </div>
            </div>

            {/* Payload preview & Copy button */}
            <button
              onClick={copyQRPayload}
              className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-400 flex items-center justify-center gap-1.5 transition-colors"
            >
              {copiedPayload ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedPayload ? "Đã sao chép chuỗi mã hóa QR" : "Sao chép chuỗi Payload để test máy quét"}
            </button>
          </div>
        </div>
      )}

      {/* PRINTABLE E-TICKET MODAL */}
      {printModalTicket && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 w-full max-w-lg rounded-3xl border border-slate-800 shadow-2xl overflow-hidden relative">
            <button
              onClick={() => setPrintModalTicket(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-slate-800 text-slate-400 hover:text-white z-10 print:hidden"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Printable Area */}
            <div id="printable-ticket" className="p-6 md:p-8 space-y-6 text-slate-100 bg-slate-950">
              {/* Ticket Top Branding */}
              <div className="flex items-center justify-between pb-4 border-b border-dashed border-slate-800">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-indigo-600 flex items-center justify-center text-white font-bold text-sm">
                    VT
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm text-white tracking-wider">VIETTICKET CHAIN</h3>
                    <p className="text-[10px] text-indigo-400 uppercase font-mono">OFFICIAL BLOCKCHAIN E-TICKET</p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                    VALID • ACTIVE
                  </span>
                  <div className="font-mono text-xs font-bold text-slate-300 mt-1">{printModalTicket.ticket_code}</div>
                </div>
              </div>

              {/* Event Details */}
              <div className="space-y-1">
                <h2 className="text-xl font-extrabold text-white">{printModalTicket.event_name}</h2>
                <p className="text-xs text-slate-400">
                  📍 {printModalTicket.venue_name || "Sân Vận Động Quốc Gia Mỹ Đình, Hà Nội"}
                </p>
                <p className="text-xs text-indigo-300">
                  ⏰ {new Date(printModalTicket.start_at || Date.now()).toLocaleString("vi-VN")}
                </p>
              </div>

              {/* Attendee Pass Card */}
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500 text-[11px] block">Khách tham dự:</span>
                    <strong className="text-white text-sm">{printModalTicket.attendee_name}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[11px] block">Số CCCD (Masked):</span>
                    <strong className="text-slate-200 font-mono text-sm">{printModalTicket.attendee_id_card_masked || printModalTicket.attendee_id_card}</strong>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                  <div>
                    <span className="text-slate-500 text-[11px] block">Khu vực / Khán đài:</span>
                    <strong className="text-indigo-300">Khán đài A (VIP)</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[11px] block">Số ghế ngồi:</span>
                    <strong className="text-amber-400 font-mono text-sm">Ghế A-01</strong>
                  </div>
                </div>
              </div>

              {/* QR Code Verification Section */}
              <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-2xl bg-white text-slate-900 shadow-lg">
                <div className="shrink-0 p-1">
                  <QRCodeSVG
                    value={JSON.stringify({
                      t: printModalTicket.id,
                      c: printModalTicket.ticket_code,
                      h: printModalTicket.ticket_hash?.slice(0, 16),
                    })}
                    size={110}
                    level="H"
                  />
                </div>
                <div className="text-xs space-y-1 text-center sm:text-left">
                  <span className="inline-block px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 font-bold text-[10px]">
                    SECURE CREDENTIAL
                  </span>
                  <div className="font-mono text-[10px] text-slate-600 break-all">
                    Hash: {printModalTicket.ticket_hash?.slice(0, 32)}...
                  </div>
                  <p className="text-[11px] text-slate-700 leading-tight">
                    Xuất trình mã này tại cổng soát vé. Hệ thống tự động đối chiếu mã băm on-chain trên Smart Contract.
                  </p>
                </div>
              </div>

              {/* Footer Notice */}
              <div className="text-[10px] text-slate-500 text-center space-y-1 pt-2 border-t border-slate-800">
                <p>Vé chỉ có giá trị cho 01 lần vào cổng duy nhất. Nghiêm cấm chụp ảnh bán lại.</p>
                <p className="font-mono">VietTicket Chain v1.2 • Verified on Hardhat Node #31337</p>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="p-4 bg-slate-900 border-t border-slate-800 flex gap-3 print:hidden">
              <button
                onClick={() => window.print()}
                className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition-all"
              >
                <Printer className="w-4 h-4" /> In vé ngay / Lưu file PDF
              </button>
              <button
                onClick={() => setPrintModalTicket(null)}
                className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs transition-colors"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
