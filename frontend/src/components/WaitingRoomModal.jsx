import React, { useEffect, useState } from "react";
import api from "../services/api";
import { Users, Clock, ShieldCheck, Sparkles, CheckCircle2, RefreshCw } from "lucide-react";

export default function WaitingRoomModal({ event, onAdmitted, onClose }) {
  const [queueData, setQueueData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let intervalId = null;

    const joinAndPollQueue = async () => {
      try {
        const res = await api.post(`/waiting-room/${event.id}/join`);
        const data = res.data;
        setQueueData(data);
        setLoading(false);

        if (data.status === "ALLOWED") {
          setTimeout(() => {
            onAdmitted(data.accessPass);
          }, 800);
          return;
        }

        // Poll every 3 seconds
        intervalId = setInterval(async () => {
          try {
            const statusRes = await api.get(`/waiting-room/${event.id}/status`);
            const statusData = statusRes.data;
            setQueueData(statusData);

            if (statusData.status === "ALLOWED") {
              clearInterval(intervalId);
              setTimeout(() => {
                onAdmitted(statusData.accessPass);
              }, 800);
            }
          } catch (err) {
            console.error("Queue poll error:", err);
          }
        }, 3000);
      } catch (err) {
        setError(err.message || "Không thể tham gia hàng đợi");
        setLoading(false);
      }
    };

    if (event?.id) {
      joinAndPollQueue();
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [event?.id, onAdmitted]);

  const position = queueData?.position || 1;
  const totalWaiting = queueData?.totalWaiting || 10;
  const estimatedSeconds = queueData?.estimatedWaitSeconds || 15;
  const isAllowed = queueData?.status === "ALLOWED";

  // Calculate percentage of progress (inverse of position)
  const progressPercent = totalWaiting > 0
    ? Math.min(100, Math.max(10, Math.round(((totalWaiting - position + 1) / totalWaiting) * 100)))
    : 100;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-fade-in">
      <div className="glass-card max-w-lg w-full rounded-3xl p-8 border border-indigo-500/30 space-y-6 shadow-2xl relative overflow-hidden text-center">
        {/* Glowing aura */}
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-48 h-48 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none" />

        {isAllowed ? (
          <div className="space-y-4 py-4 animate-scale-up">
            <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-2xl font-black text-white">ĐÃ ĐẾN LƯỢT CỦA BẠN!</h3>
              <p className="text-sm text-emerald-300">Bạn đã nhận được Access Pass độc quyền (có hiệu lực trong 10 phút).</p>
            </div>
            <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Đang chuyển vào quầy chọn vé...
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Header */}
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-bold uppercase tracking-wider">
                <Users className="w-3.5 h-3.5" /> Virtual Waiting Room
              </div>
              <h2 className="text-2xl font-black text-white">{event.name}</h2>
              <p className="text-xs text-slate-400">
                Sự kiện đang có lượng truy cập rất cao. Hệ thống xếp hàng công bằng bảo vệ quyền mua của người hâm mộ thật.
              </p>
            </div>

            {/* Position Display */}
            <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4">
              <div className="grid grid-cols-2 gap-4 divide-x divide-slate-800">
                <div className="space-y-1">
                  <span className="text-xs text-slate-400">Vị trí của bạn:</span>
                  <div className="text-3xl font-black text-indigo-400 font-mono">
                    #{position}
                  </div>
                  <span className="text-[11px] text-slate-500">trên tổng số {totalWaiting} người</span>
                </div>
                <div className="space-y-1 pl-4">
                  <span className="text-xs text-slate-400">Thời gian chờ dự kiến:</span>
                  <div className="text-3xl font-black text-amber-400 font-mono flex items-center justify-center gap-1">
                    <Clock className="w-5 h-5 text-amber-400 inline" />
                    {estimatedSeconds}s
                  </div>
                  <span className="text-[11px] text-slate-500">tự động cập nhật</span>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5 pt-2 text-left">
                <div className="flex justify-between text-xs text-slate-400 font-medium">
                  <span>Tiến độ xếp hàng</span>
                  <span>{progressPercent}%</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-500 rounded-full"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Security Notes */}
            <div className="p-3.5 rounded-xl bg-indigo-950/40 border border-indigo-500/20 text-left text-xs text-slate-300 space-y-1">
              <div className="font-semibold text-indigo-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-indigo-400" /> Cơ chế chống Bot & Đầu cơ:
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Vui lòng không tắt tab này. Mỗi tài khoản chỉ được cấp một số thứ tự duy nhất bằng thuật toán Redis Sorted Sets.
              </p>
            </div>

            <button
              onClick={onClose}
              className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
            >
              Hủy và quay lại trang chủ
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
