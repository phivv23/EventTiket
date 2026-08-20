import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../context/ToastContext";
import WaitingRoomModal from "../components/WaitingRoomModal";
import {
  Calendar,
  MapPin,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ShoppingCart,
  Layers,
  Lock,
  Unlock,
  Clock,
  Flame,
  Info,
  QrCode,
  CreditCard,
  Building2,
  Copy,
  Check,
  X,
  ExternalLink,
  Zap,
  Users,
} from "lucide-react";

export default function EventDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();

  const [event, setEvent] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState("PAYOS"); // "PAYOS" | "VIETQR"
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [error, setError] = useState(null);
  const [successData, setSuccessData] = useState(null);

  // Virtual Waiting Room State
  const [showWaitingRoom, setShowWaitingRoom] = useState(false);
  const [hasAccessPass, setHasAccessPass] = useState(false);

  // Seat Map & Lock State
  const [selectedSection, setSelectedSection] = useState(null);
  const [selectedSeat, setSelectedSeat] = useState(null);
  const [seatLockToken, setSeatLockToken] = useState(null);
  const [lockExpiresIn, setLockExpiresIn] = useState(null);
  const [locking, setLocking] = useState(false);

  // Payment Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentData, setPaymentData] = useState(null);
  const [paymentStatus, setPaymentStatus] = useState("PENDING");
  const [paymentStatusError, setPaymentStatusError] = useState("");
  const [copiedMemo, setCopiedMemo] = useState(false);
  const [paymentCountdown, setPaymentCountdown] = useState(900); // 15 mins (900s)

  useEffect(() => {
    async function fetchEvent() {
      try {
        const res = await api.get(`/events/${id}`);
        setEvent(res.data);
        if (res.data?.categories?.length > 0) {
          setSelectedCategory(res.data.categories[0].id);
        }
        if (res.data?.sections?.length > 0) {
          setSelectedSection(res.data.sections[0].id);
        }
      } catch (err) {
        setError("Không thể tải thông tin sự kiện");
      } finally {
        setLoading(false);
      }
    }
    fetchEvent();
  }, [id]);

  // Lock Timer Countdown
  useEffect(() => {
    if (!lockExpiresIn || lockExpiresIn <= 0) return;
    const timer = setInterval(() => {
      setLockExpiresIn((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setSelectedSeat(null);
          setSeatLockToken(null);
          toast.warning("Đã hết thời gian giữ chỗ ghế! Ghế đã được tự động mở khóa.");
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockExpiresIn, toast]);

  // Checkout Polling & 15m Countdown
  useEffect(() => {
    if (!showPaymentModal || !paymentData?.orderId) return;

    setPaymentCountdown(900);
    setPaymentStatus("PENDING");
    setPaymentStatusError("");
    const countdownTimer = setInterval(() => {
      setPaymentCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    // Auto-polling order status every 3 seconds
    const statusPoller = setInterval(async () => {
      try {
        const statusRes = await api.get(`/payments/${paymentData.orderId}/status`);
        const nextStatus = statusRes.data?.data?.status || statusRes.data?.status;
        if (nextStatus) setPaymentStatus(nextStatus);
        if (nextStatus === "PAID") {
          clearInterval(statusPoller);
          clearInterval(countdownTimer);
          setShowPaymentModal(false);
          toast.success("Thanh toán thành công! Vé RTB đã được phát hành và ghi nhận vào ví của bạn.");
          navigate("/my-tickets?orderStatus=success");
        } else if (["FAILED", "CANCELLED", "EXPIRED"].includes(nextStatus)) {
          clearInterval(statusPoller);
          clearInterval(countdownTimer);
        }
      } catch (err) {
        setPaymentStatusError("Mất kết nối khi kiểm tra thanh toán. Hệ thống sẽ tự thử lại.");
      }
    }, 3000);

    return () => {
      clearInterval(countdownTimer);
      clearInterval(statusPoller);
    };
  }, [showPaymentModal, paymentData?.orderId, navigate, toast]);

  const handleDeselectSeat = async () => {
    if (!selectedSeat) return;
    const currentSeat = selectedSeat;
    const currentToken = seatLockToken;

    setLocking(true);
    try {
      if (currentToken) {
        await api.post(`/events/${event.id}/seats/unlock`, {
          seatId: currentSeat.id,
          lockToken: currentToken,
        });
      }
      setSelectedSeat(null);
      setSeatLockToken(null);
      setLockExpiresIn(null);

      // Free seat in local event state
      setEvent((prev) => ({
        ...prev,
        seats: prev.seats?.map((s) => (s.id === currentSeat.id ? { ...s, isTemporarilyLocked: false } : s)),
      }));

      toast.info(`Đã hủy chọn ghế ${currentSeat.row_label}${currentSeat.seat_number}`);
    } catch (err) {
      console.error("Failed to unlock seat:", err);
      setSelectedSeat(null);
      setSeatLockToken(null);
      setLockExpiresIn(null);
    } finally {
      setLocking(false);
    }
  };

  const handleSelectSeat = async (seat) => {
    if (!user) {
      toast.warning("Vui lòng đăng nhập để chọn ghế và giữ chỗ");
      navigate("/login");
      return;
    }

    // 1. If clicking the already selected seat -> toggle to deselect & unlock
    if (selectedSeat?.id === seat.id) {
      await handleDeselectSeat();
      return;
    }

    // 2. If seat is sold or locked by someone else
    if (seat.status === "SOLD") {
      toast.warning("Ghế này đã bán");
      return;
    }
    if (seat.isTemporarilyLocked && (!selectedSeat || selectedSeat.id !== seat.id)) {
      toast.warning("Ghế này đang được người khác giữ chỗ. Vui lòng chọn ghế khác.");
      return;
    }

    setLocking(true);
    setError(null);
    try {
      // 3. If currently holding another seat, release it first
      if (selectedSeat && seatLockToken) {
        try {
          await api.post(`/events/${event.id}/seats/unlock`, {
            seatId: selectedSeat.id,
            lockToken: seatLockToken,
          });
        } catch (_) {}
      }

      const res = await api.post(`/events/${event.id}/seats/lock`, { seatId: seat.id });
      const lockData = res.data?.data || res.data;
      const prevSeatId = selectedSeat?.id;

      setSelectedSeat(seat);
      setSeatLockToken(lockData.lockToken);
      setLockExpiresIn(lockData.expiresIn || 600);
      setQuantity(1); // Pin quantity to 1 when selecting a specific seat

      // Update seats state locally
      setEvent((prev) => ({
        ...prev,
        seats: prev.seats?.map((s) => {
          if (s.id === seat.id) return { ...s, isTemporarilyLocked: true };
          if (prevSeatId && s.id === prevSeatId) return { ...s, isTemporarilyLocked: false };
          return s;
        }),
      }));

      toast.success(`Đã giữ chỗ ghế Hàng ${seat.row_label} - Số ${seat.seat_number} trong 10 phút!`);
    } catch (err) {
      const errMsg = err.response?.data?.message || err.message || "Ghế đang được giữ bởi người khác";
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setLocking(false);
    }
  };

  const initiatePurchaseFlow = () => {
    if (!user) {
      navigate("/login");
      return;
    }

    // If event is in high demand and user hasn't gotten accessPass yet, enter waiting room
    if (!hasAccessPass && event?.sales_status === "GENERAL_SALE") {
      setShowWaitingRoom(true);
      return;
    }

    handleOpenPayment();
  };

  const handleOpenPayment = async () => {
    setPurchasing(true);
    setError(null);
    try {
      // 1. Create Order & RTB
      const res = await api.post("/tickets/purchase-rtb", {
        eventId: event.id,
        categoryId: selectedCategory,
        quantity,
        paymentMethod,
      });

      const orderData = res.data;

      // 2. Fetch Payment Payload (PayOS or direct VietQR)
      if (paymentMethod === "PAYOS") {
        try {
          const payosRes = await api.get(`/payments/${orderData.orderId}/payos`);
          setPaymentData({
            ...payosRes.data,
            isPayOS: true,
          });
        } catch (_) {
          // Fallback to VietQR
          const qrRes = await api.get(`/payments/${orderData.orderId}/vietqr`);
          setPaymentData({
            ...qrRes.data,
            isPayOS: false,
          });
        }
      } else {
        const qrRes = await api.get(`/payments/${orderData.orderId}/vietqr`);
        setPaymentData({
          ...qrRes.data,
          isPayOS: false,
        });
      }

      setShowPaymentModal(true);
      setSuccessData(orderData);
    } catch (err) {
      const errMsg = err.response?.data?.message || err.message || "Không thể khởi tạo đơn hàng";
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setPurchasing(false);
    }
  };

  const copyToClipboard = (text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedMemo(true);
    toast.info(`Đã sao chép: ${text}`);
    setTimeout(() => setCopiedMemo(false), 2000);
  };

  if (loading) return <div className="text-center py-24 text-slate-400">Đang tải thông tin sự kiện...</div>;
  if (!event) return <div className="text-center py-24 text-rose-400">Không tìm thấy sự kiện</div>;

  const currentCategory = event.categories?.find((c) => c.id === selectedCategory);
  const totalPrice = (currentCategory?.base_price || 0) * quantity;
  const filteredSeats = event.seats?.filter((s) => s.section_id === selectedSection) || [];

  return (
    <div className="space-y-8">
      {/* Event Header Banner */}
      <div className="relative rounded-3xl overflow-hidden glass-card border border-slate-800">
        <div className="h-64 sm:h-80 relative">
          <img
            src={event.banner_url || "https://images.unsplash.com/photo-1540039155733-5bb30b53aa14?w=1200"}
            alt={event.name}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-transparent" />
          <div className="absolute bottom-6 left-6 right-6 space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase bg-indigo-600/90 backdrop-blur-md text-white border border-indigo-400/30">
              {event.sales_status}
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold text-white">{event.name}</h1>
            <div className="flex flex-wrap gap-4 text-xs text-slate-300">
              <span className="flex items-center gap-1.5"><Calendar className="w-4 h-4 text-indigo-400" /> {new Date(event.start_at).toLocaleString("vi-VN")}</span>
              <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4 text-emerald-400" /> {event.venue_name} - {event.venue_location}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left: Description & Interactive Seat Map */}
        <div className="lg:col-span-2 space-y-6">
          <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-4">
            <h3 className="text-lg font-bold text-white">Giới thiệu sự kiện</h3>
            <p className="text-slate-300 text-sm leading-relaxed whitespace-pre-line">{event.description}</p>
          </div>

          {/* Interactive Seat Map */}
          <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Layers className="w-5 h-5 text-indigo-400" /> Sơ đồ chọn ghế ngồi trực quan
                </h3>
                <p className="text-xs text-slate-400">Chọn khán đài và vị trí ghế mong muốn để giữ chỗ tức thì</p>
              </div>
              {selectedSeat && (
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold">
                    <CheckCircle2 className="w-4 h-4" /> Đã giữ Hàng {selectedSeat.row_label} - Ghế {selectedSeat.seat_number}
                  </div>
                  <button
                    type="button"
                    onClick={handleDeselectSeat}
                    disabled={locking}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-semibold flex items-center gap-1 transition-all"
                    title="Bấm để hủy chọn ghế"
                  >
                    <X className="w-3.5 h-3.5" /> Hủy chọn
                  </button>
                </div>
              )}
            </div>

            {/* Section Switcher */}
            {event.sections?.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {event.sections.map((sec) => (
                  <button
                    key={sec.id}
                    onClick={() => setSelectedSection(sec.id)}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
                      selectedSection === sec.id
                        ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/30"
                        : "bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
                    }`}
                  >
                    {sec.name} ({sec.capacity} chỗ)
                  </button>
                ))}
              </div>
            )}

            {/* Stadium Stage */}
            <div className="relative p-6 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-6 text-center">
              <div className="w-3/4 mx-auto py-2 rounded-xl bg-indigo-950/60 border border-indigo-500/30 text-xs font-bold text-indigo-300 uppercase tracking-widest">
                ⚽ SÂN CỎ / SÂN KHẤU CHÍNH 🎤
              </div>

              {/* Grid of Seats */}
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 justify-center max-w-xl mx-auto">
                {filteredSeats.map((seat) => {
                  const isSelected = selectedSeat?.id === seat.id;
                  const isLocked = seat.isTemporarilyLocked;
                  const isSold = seat.status === "SOLD";

                  return (
                    <button
                      key={seat.id}
                      type="button"
                      onClick={() => handleSelectSeat(seat)}
                      disabled={(isLocked && !isSelected) || isSold || locking}
                      title={
                        isSelected
                          ? "Bấm vào để hủy chọn ghế này"
                          : isSold
                          ? "Ghế đã bán"
                          : isLocked
                          ? "Ghế đang được người khác giữ chỗ"
                          : `Hàng ${seat.row_label} - Ghế ${seat.seat_number}`
                      }
                      className={`h-10 rounded-xl text-[11px] font-mono font-bold flex flex-col items-center justify-center transition-all ${
                        isSelected
                          ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/40 scale-105 ring-2 ring-indigo-400"
                          : isSold
                          ? "bg-slate-900 text-slate-600 border border-slate-800 cursor-not-allowed"
                          : isLocked
                          ? "bg-amber-500/20 text-amber-300 border border-amber-500/30 cursor-not-allowed"
                          : "bg-slate-900 border border-slate-800 text-slate-300 hover:border-indigo-500 hover:bg-slate-800"
                      }`}
                    >
                      <span>{seat.row_label}{seat.seat_number}</span>
                    </button>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center justify-center gap-4 text-slate-400 text-[11px] pt-4 border-t border-slate-800/60">
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-slate-900 border border-slate-800" /> Trống</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-indigo-600" /> Đang chọn</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-500/20 border border-amber-500/30" /> Đang giữ chỗ</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-slate-900 border border-slate-800 text-slate-600" /> Đã bán</span>
              </div>

              {lockExpiresIn && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-bold">
                  <Clock className="w-3.5 h-3.5" /> Ghế được giữ trong {Math.floor(lockExpiresIn / 60)}:{(lockExpiresIn % 60).toString().padStart(2, "0")}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Booking Summary & Payment Selection */}
        <div className="space-y-6">
          <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-6 sticky top-24">
            <h3 className="text-lg font-bold text-white">Đặt mua Right-to-Buy (RTB)</h3>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {successData && !showPaymentModal ? (
              <div className="space-y-4 text-center py-4">
                <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto shadow-xl shadow-emerald-500/20">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-bold text-white text-base">Đặt mua thành công!</h4>
                  <p className="text-xs text-slate-400 font-mono">Mã đơn: {successData.orderCode}</p>
                </div>
                <button
                  onClick={() => navigate("/my-tickets")}
                  className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/30"
                >
                  Xem vé trong ví của tôi
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Category Selection */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-300">Chọn hạng vé:</label>
                  <div className="space-y-2">
                    {event.categories?.map((cat) => (
                      <div
                        key={cat.id}
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center justify-between text-xs ${
                          selectedCategory === cat.id
                            ? "bg-indigo-600/20 border-indigo-500 text-white shadow-lg shadow-indigo-600/20"
                            : "bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700"
                        }`}
                      >
                        <div>
                          <div className="font-bold text-slate-200">{cat.name}</div>
                          <div className="text-[11px] text-slate-500">Còn lại: {cat.available_inventory} vé</div>
                        </div>
                        <div className="font-bold text-indigo-400 text-sm">
                          {Number(cat.base_price).toLocaleString("vi-VN")} VND
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Selected Seat Indicator in Booking Form */}
                {selectedSeat && (
                  <div className="p-3 rounded-2xl bg-indigo-950/60 border border-indigo-500/30 text-xs flex items-center justify-between animate-fade-in">
                    <div className="flex items-center gap-2 text-indigo-200">
                      <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
                      <div>
                        <span className="text-[11px] text-slate-400 block">Vị trí ghế đã giữ chỗ:</span>
                        <strong className="text-white font-mono text-sm">
                          Hàng {selectedSeat.row_label} - Ghế {selectedSeat.seat_number}
                        </strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleDeselectSeat}
                      disabled={locking}
                      className="px-2.5 py-1 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-[11px] font-bold flex items-center gap-1 transition-all"
                    >
                      <X className="w-3.5 h-3.5" /> Hủy
                    </button>
                  </div>
                )}

                {/* Quantity */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-300">Số lượng vé:</label>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                      disabled={Boolean(selectedSeat)}
                      className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 disabled:opacity-50 text-white font-bold flex items-center justify-center hover:bg-slate-800 transition-colors"
                    >
                      -
                    </button>
                    <span className="font-bold text-white text-base px-2">{quantity}</span>
                    <button
                      onClick={() => setQuantity(Math.min(4, quantity + 1))}
                      disabled={Boolean(selectedSeat)}
                      className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 disabled:opacity-50 text-white font-bold flex items-center justify-center hover:bg-slate-800 transition-colors"
                    >
                      +
                    </button>
                    <span className="text-[11px] text-slate-500 ml-auto">
                      {selectedSeat ? "(Khóa 1 vé theo ghế chọn)" : "(Tối đa 4 vé/user)"}
                    </span>
                  </div>
                </div>

                {/* Payment Gateway Selection */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-300">Phương thức thanh toán:</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("PAYOS")}
                      className={`p-3 rounded-2xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-all ${
                        paymentMethod === "PAYOS"
                          ? "bg-violet-600/20 border-violet-500 text-white shadow-md shadow-violet-600/20"
                          : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-1 text-violet-400 font-bold">
                        <Zap className="w-3.5 h-3.5" /> PayOS
                      </div>
                      <span className="text-[10px] text-slate-400">Tự động 1s</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("VIETQR")}
                      className={`p-3 rounded-2xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-all ${
                        paymentMethod === "VIETQR"
                          ? "bg-indigo-600/20 border-indigo-500 text-white shadow-md shadow-indigo-600/20"
                          : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-1 text-indigo-400 font-bold">
                        <QrCode className="w-3.5 h-3.5" /> VietQR
                      </div>
                      <span className="text-[10px] text-slate-400">Napas247</span>
                    </button>
                  </div>
                </div>

                {/* Summary */}
                <div className="pt-4 border-t border-slate-800 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Đơn giá:</span>
                    <span className="font-mono text-slate-200">
                      {currentCategory ? Number(currentCategory.base_price).toLocaleString("vi-VN") : 0} VND
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Phí gas Blockchain:</span>
                    <span className="font-mono text-emerald-400 font-semibold">0 VND (Tài trợ 100%)</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-800/60 font-bold text-sm">
                    <span className="text-white">Tổng thanh toán:</span>
                    <span className="text-indigo-400">{totalPrice.toLocaleString("vi-VN")} VND</span>
                  </div>
                </div>

                <button
                  onClick={initiatePurchaseFlow}
                  disabled={purchasing}
                  className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition-all hover:scale-[1.02]"
                >
                  <ShoppingCart className="w-4 h-4" />
                  {purchasing ? "Đang khởi tạo đơn hàng..." : paymentMethod === "PAYOS" ? "Thanh toán qua PayOS (Tự động 1s)" : "Thanh toán VietQR Napas247"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Virtual Waiting Room Modal */}
      {showWaitingRoom && event && (
        <WaitingRoomModal
          event={event}
          onAdmitted={(pass) => {
            setHasAccessPass(true);
            setShowWaitingRoom(false);
            toast.success("Bạn đã qua phòng chờ! Tiếp tục thanh toán...");
            handleOpenPayment();
          }}
          onClose={() => setShowWaitingRoom(false)}
        />
      )}

      {/* Dynamic Payment Modal (PayOS / VietQR) */}
      {showPaymentModal && paymentData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="glass-card max-w-lg w-full p-6 md:p-8 rounded-3xl border border-indigo-500/30 shadow-2xl space-y-5 relative max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setShowPaymentModal(false)}
              className="absolute top-5 right-5 p-2 rounded-full bg-slate-900 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-center space-y-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-500/20 text-violet-300 text-xs font-bold mb-1">
                {paymentData.isPayOS ? <Zap className="w-3.5 h-3.5" /> : <QrCode className="w-3.5 h-3.5" />}
                {paymentData.isPayOS ? "Cổng Thanh Toán PayOS (VietQR Chuẩn)" : "Thanh toán VietQR Napas247"}
              </div>
              <h3 className="text-xl font-extrabold text-white">Quét mã chuyển khoản tức thì</h3>
              <p className="text-xs text-slate-400">Mở App Ngân hàng bất kỳ để quét mã và tự động nhận vé</p>
            </div>

            {/* 15m Countdown Banner & Live Polling Status */}
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-amber-300 font-medium">
                <Clock className="w-4 h-4 text-amber-400 animate-pulse" />
                <span>Hết hạn giữ chỗ sau:</span>
              </div>
              <div className="font-mono font-bold text-amber-400 text-sm">
                {Math.floor(paymentCountdown / 60).toString().padStart(2, "0")}:
                {(paymentCountdown % 60).toString().padStart(2, "0")}
              </div>
            </div>

            {/* Live Auto-detecting indicator */}
            <div className={`flex items-center justify-center gap-2 text-[11px] py-2 px-3 rounded-xl border ${
              ["FAILED", "CANCELLED", "EXPIRED"].includes(paymentStatus)
                ? "text-rose-300 bg-rose-950/40 border-rose-500/20"
                : "text-amber-300 bg-amber-950/40 border-amber-500/20"
            }`}>
              <Clock className="w-3.5 h-3.5" />
              <span>
                {paymentStatus === "FAILED" && "Thanh toán thất bại. Bạn có thể đóng cửa sổ và tạo lại đơn."}
                {paymentStatus === "CANCELLED" && "Giao dịch đã bị hủy. Không chuyển tiền cho đơn này."}
                {paymentStatus === "EXPIRED" && "Đơn đã hết hạn giữ chỗ. Vui lòng tạo đơn mới."}
                {!["FAILED", "CANCELLED", "EXPIRED"].includes(paymentStatus) && "Đang chờ cổng thanh toán xác nhận giao dịch."}
              </span>
            </div>
            {paymentStatusError && <p role="status" className="text-center text-[11px] text-slate-400">{paymentStatusError}</p>}

            {/* QR Image Frame */}
            <div className="flex justify-center p-3 rounded-2xl bg-white max-w-[260px] mx-auto shadow-xl">
              <img
                src={paymentData.qrCode || paymentData.qrImageUrl}
                alt="Payment QR"
                className="w-full h-auto rounded-lg"
              />
            </div>

            {/* PayOS Checkout Link Button */}
            {paymentData.checkoutUrl && (
              <a
                href={paymentData.checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="w-full py-2.5 rounded-xl bg-violet-600/20 hover:bg-violet-600 border border-violet-500/40 text-violet-300 hover:text-white text-xs font-bold flex items-center justify-center gap-2 transition-all"
              >
                Mở trang thanh toán PayOS Checkout <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            {/* Transfer Details */}
            <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Số tài khoản:</span>
                <span className="font-mono font-bold text-indigo-300">{paymentData.accountNumber || paymentData.bankInfo?.accountNo}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Chủ tài khoản:</span>
                <span className="font-bold text-white">{paymentData.accountName || paymentData.bankInfo?.accountName}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Số tiền:</span>
                <span className="font-bold text-emerald-400 text-sm">{paymentData.amount?.toLocaleString("vi-VN")} VND</span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-slate-800">
                <span className="text-slate-400">Nội dung chuyển khoản:</span>
                <button
                  onClick={() => copyToClipboard(`VTK ${paymentData.orderCode}`)}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/40 font-mono font-bold text-xs flex items-center gap-1.5 hover:bg-indigo-600 hover:text-white transition-all"
                >
                  {copiedMemo ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>VTK {paymentData.orderCode}</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
