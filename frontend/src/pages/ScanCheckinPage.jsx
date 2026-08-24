import React, { useState, useEffect, useRef } from "react";
import api from "../services/api";
import { Html5Qrcode } from "html5-qrcode";
import {
  ensureScannerIdentity,
  loadOfflineState,
  saveOfflineCatalog,
  createSignedOfflineScan,
  clearSyncedScans,
  verifyServerSignature,
} from "../services/offlineScannerStore";
import {
  QrCode,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  RefreshCw,
  AlertTriangle,
  Radio,
  Wifi,
  WifiOff,
  Activity,
  Check,
  Download,
  UploadCloud,
  Database,
  Camera,
  CameraOff,
  FlipHorizontal,
  Volume2,
} from "lucide-react";

export default function ScanCheckinPage() {
  const [qrInput, setQrInput] = useState("");
  const [gateId, setGateId] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [recentLogs, setRecentLogs] = useState([]);
  const [stats, setStats] = useState({ totalScans: 0, successCount: 0, rejectedCount: 0 });
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [eventId, setEventId] = useState("");
  const [deviceIdentity, setDeviceIdentity] = useState(null);
  const deviceId = deviceIdentity?.deviceId || "";
  const [assignments, setAssignments] = useState([]);

  // Live Camera State
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState("environment"); // "environment" | "user"
  const [cameraError, setCameraError] = useState(null);
  const html5QrCodeRef = useRef(null);
  const isProcessingRef = useRef(false);

  // Offline State
  const [offlineCatalog, setOfflineCatalog] = useState(null);
  const [serverPublicKey, setServerPublicKey] = useState(null);
  const [offlineUsed, setOfflineUsed] = useState([]);
  const [offlineQueue, setOfflineQueue] = useState([]);

  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState(null);

  const fetchLogsAndStats = async () => {
    try {
      const [logsRes, statsRes] = await Promise.all([
        api.get("/checkins/recent"),
        api.get("/checkins/stats").catch(() => ({ data: { totalScans: 0, successCount: 0, rejectedCount: 0 } })),
      ]);
      setRecentLogs(logsRes.data || []);
      setStats(statsRes.data || { totalScans: 0, successCount: 0, rejectedCount: 0 });
    } catch (err) {
      console.error("Failed to load logs/stats:", err);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [identity, offlineState, assignmentRes] = await Promise.all([
          ensureScannerIdentity(), loadOfflineState(), api.get("/checkins/assignments"),
        ]);
        if (!active) return;
        setDeviceIdentity(identity);
        setOfflineCatalog(offlineState.catalog);
        setServerPublicKey(offlineState.serverPublicKey);
        setOfflineQueue(offlineState.queue || []);
        setOfflineUsed(offlineState.used || []);
        const available = (assignmentRes.data || []).filter((assignment) => assignment.active && assignment.deviceId === identity.deviceId && assignment.deviceStatus === "ACTIVE");
        setAssignments(available);
        if (available[0]) { setEventId(available[0].eventId); setGateId(available[0].gateId); }
        fetchLogsAndStats();
      } catch (error) {
        setSyncMessage("Không thể khởi tạo kho bảo mật máy quét: " + error.message);
      }
    })();
    return () => { active = false; };
  }, []);

  const playSound = (isSuccess) => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (isSuccess) {
        osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
        osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1); // A5
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
        osc.start();
        osc.stop(ctx.currentTime + 0.35);
      } else {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(220, ctx.currentTime);
        osc.frequency.setValueAtTime(160, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45);
        osc.start();
        osc.stop(ctx.currentTime + 0.45);
      }
    } catch (_) {}
  };

  const handleDownloadCatalog = async () => {
    try {
      if (!eventId || !gateId || !deviceId) throw new Error("Thiết bị chưa được phân công event/gate");
      const [catalogRes, keyRes] = await Promise.all([
        api.get(`/checkins/events/${eventId}/offline-catalog`, { params: { gateId, deviceId } }),
        api.get("/checkins/public-key"),
      ]);
      const catalogData = catalogRes.data;
      const { signature, ...signedPayload } = catalogData;
      if (!(await verifyServerSignature(signedPayload, signature, keyRes.data.publicKey))) throw new Error("Chữ ký catalog không hợp lệ");
      if (catalogData.keyVersion !== keyRes.data.keyVersion) throw new Error("Phiên bản khóa catalog không còn được tin cậy");
      const now = Date.now();
      if (
        catalogData.eventId !== eventId || catalogData.gateId !== gateId || catalogData.deviceId !== deviceId ||
        now < new Date(catalogData.issuedAt).getTime() || now > new Date(catalogData.expiresAt).getTime()
      ) throw new Error("Phạm vi hoặc thời hạn catalog không hợp lệ");
      await saveOfflineCatalog(catalogData, keyRes.data.publicKey);
      setOfflineCatalog(catalogData);
      setServerPublicKey(keyRes.data.publicKey);
      setSyncMessage(`Đã tải trước ${catalogData.tickets.length} vé vào bộ nhớ máy quét ngoại tuyến`);
      setTimeout(() => setSyncMessage(null), 4000);
    } catch (err) {
      setSyncMessage("Lỗi tải catalog ngoại tuyến: " + err.message);
    }
  };

  const handleSyncOfflineScans = async () => {
    if (offlineQueue.length === 0) return;
    setSyncing(true);
    try {
      if (!offlineCatalog) throw new Error("Không có catalog đã ký để đối chiếu");
      const res = await api.post("/checkins/sync-offline", { scans: offlineQueue, deviceId, catalog: offlineCatalog });
      setSyncMessage(
        `Đồng bộ hoàn tất: ${res.data.processedSuccess} thành công, ${res.data.alreadyUsed} trùng lặp`
      );
      const completedIds = (res.data.results || []).map((result) => result.scanId);
      const state = await clearSyncedScans(completedIds);
      setOfflineQueue(state.queue);
      fetchLogsAndStats();
      setTimeout(() => setSyncMessage(null), 5000);
    } catch (err) {
      setSyncMessage("Lỗi đồng bộ: " + err.message);
    } finally {
      setSyncing(false);
    }
  };

  // Core Verification Logic (used by both Camera & Manual Textarea)
  const processQRVerification = async (rawQrString) => {
    if (!rawQrString || isProcessingRef.current) return;
    isProcessingRef.current = true;
    setScanning(true);
    setScanResult(null);

    let parsedPayload;
    try {
      parsedPayload = JSON.parse(rawQrString);
    } catch (_) {
      const errObj = { success: false, reason: "Mã QR không đúng định dạng JSON của VietTicket Chain" };
      setScanResult(errObj);
      playSound(false);
      setScanning(false);
      setTimeout(() => { isProcessingRef.current = false; }, 2000);
      return;
    }

    if (isOfflineMode) {
      const { signature, ...signedQrPayload } = parsedPayload;
      const ticketId = parsedPayload.ticketId;
      const matchedTicket = offlineCatalog?.tickets?.find((t) => t.id === ticketId && t.code === parsedPayload.ticketCode);
      const signatureValid = offlineCatalog && serverPublicKey && await verifyServerSignature(signedQrPayload, signature, serverPublicKey).catch(() => false);
      const currentSlot = Math.floor(Date.now() / 1000 / 15);
      const slotValid = Math.abs(currentSlot - Number(parsedPayload.slot)) <= 1;
      const gateScopeValid = parsedPayload.scope?.eventId === offlineCatalog?.eventId && (parsedPayload.scope?.gates?.includes("*") || parsedPayload.scope?.gates?.includes(gateId));

      if (!matchedTicket || !signatureValid || !slotValid || !gateScopeValid || parsedPayload.eventId !== offlineCatalog?.eventId || offlineCatalog?.gateId !== gateId || offlineCatalog?.deviceId !== deviceId || new Date(offlineCatalog?.expiresAt) < new Date() || offlineUsed.includes(ticketId)) {
        const resultObj = {
          success: false,
          reason: offlineUsed.includes(ticketId) ? "Offline Mode: Vé đã được quét trên thiết bị này" : "Offline Mode: Vé, chữ ký, event/gate/device hoặc catalog không hợp lệ",
        };
        setScanResult(resultObj);
        playSound(false);
      } else {
        const resultObj = {
          success: true,
          ticketCode: matchedTicket.code,
          attendeeName: "Khách mời Offline",
          eventName: "Sự kiện ngoại tuyến đã tải",
          gateId,
          scannedAt: new Date().toISOString(),
          isOffline: true,
        };
        setScanResult(resultObj);
        playSound(true);

        const scan = await createSignedOfflineScan({
          ticketId: matchedTicket.id, eventId: offlineCatalog.eventId, gateId,
          scannedAt: resultObj.scannedAt, qrPayload: parsedPayload, catalogRevision: offlineCatalog.revision,
        });
        setOfflineQueue((current) => [...current, scan]);
        setOfflineUsed((current) => [...current, ticketId]);
      }

      setQrInput("");
      setScanning(false);
      setTimeout(() => { isProcessingRef.current = false; }, 2000);
      return;
    }

    // Online verification
    try {
      const res = await api.post("/checkins/verify", {
        qrPayload: rawQrString,
        gateId,
        deviceId,
        scanId: crypto.randomUUID(),
      });
      const resultObj = { success: res.data.result === "SUCCESS", ...res.data };
      setScanResult(resultObj);
      playSound(resultObj.success);
      setQrInput("");
      fetchLogsAndStats();
    } catch (err) {
      const resultObj = { success: false, reason: err.message };
      setScanResult(resultObj);
      playSound(false);
    } finally {
      setScanning(false);
      setTimeout(() => { isProcessingRef.current = false; }, 2000);
    }
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!qrInput.trim()) return;
    processQRVerification(qrInput);
  };

  // Live Camera Scanner Lifecycle
  const startCamera = async () => {
    setCameraError(null);
    try {
      const html5QrCode = new Html5Qrcode("camera-reader-viewport");
      html5QrCodeRef.current = html5QrCode;

      const config = {
        fps: 15,
        qrbox: { width: 250, height: 250 },
        aspectRatio: 1.0,
      };

      await html5QrCode.start(
        { facingMode: cameraFacing },
        config,
        (decodedText) => {
          processQRVerification(decodedText);
        },
        () => {
          // ignore frame decode fails
        }
      );
      setIsCameraActive(true);
    } catch (err) {
      console.error("Camera start error:", err);
      setCameraError("Không thể mở Camera: " + (err.message || "Vui lòng cấp quyền truy cập Camera"));
      setIsCameraActive(false);
    }
  };

  const stopCamera = async () => {
    if (html5QrCodeRef.current && html5QrCodeRef.current.isScanning) {
      try {
        await html5QrCodeRef.current.stop();
        html5QrCodeRef.current.clear();
      } catch (_) {}
    }
    setIsCameraActive(false);
  };

  const toggleCameraFacing = async () => {
    const newFacing = cameraFacing === "environment" ? "user" : "environment";
    setCameraFacing(newFacing);
    if (isCameraActive) {
      await stopCamera();
      setTimeout(() => {
        setCameraFacing(newFacing);
        startCamera();
      }, 300);
    }
  };

  useEffect(() => {
    return () => {
      if (html5QrCodeRef.current && html5QrCodeRef.current.isScanning) {
        html5QrCodeRef.current.stop().catch(() => {});
      }
    };
  }, []);

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30 text-xs font-semibold uppercase mb-2">
            <Radio className="w-3.5 h-3.5 animate-pulse" /> Live Camera Turnstile Gate Access Control
          </div>
          <h1 className="text-3xl font-extrabold text-white">Kiểm Soát Soát Vé Cổng Sân Vận Động</h1>
          <p className="text-sm text-slate-400">
            Quét mã trực tiếp qua Camera, xác thực chữ ký Ed25519 Dynamic QR và hỗ trợ Offline Gate.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleDownloadCatalog}
            disabled={!eventId || !gateId || !deviceId}
            className="px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-colors"
            title="Tải trước danh mục vé hợp lệ vào bộ nhớ trình duyệt"
          >
            <Download className="w-3.5 h-3.5 text-indigo-400" />
            <span>Tải Catalog ({offlineCatalog?.tickets?.length || 0})</span>
          </button>

          {offlineQueue.length > 0 && (
            <button
              onClick={handleSyncOfflineScans}
              disabled={syncing}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5 shadow-md shadow-emerald-600/30 transition-all"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>{syncing ? "Đang đồng bộ..." : `Đồng bộ (${offlineQueue.length})`}</span>
            </button>
          )}

          <button
            onClick={() => setIsOfflineMode(!isOfflineMode)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              isOfflineMode
                ? "bg-amber-500/20 text-amber-300 border-amber-500/30 shadow-md shadow-amber-500/20"
                : "bg-slate-900 text-slate-400 border-slate-800 hover:text-white"
            }`}
          >
            {isOfflineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-emerald-400" />}
            <span>{isOfflineMode ? "Đang chạy Offline" : "Online Sync"}</span>
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs flex items-center gap-2">
          <Database className="w-4 h-4 text-indigo-400 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      {deviceIdentity && assignments.length === 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
          <div className="font-bold">Thiết bị chưa được provision vào event/gate</div>
          <div>Device ID: <code className="select-all text-white">{deviceIdentity.deviceId}</code></div>
          <details>
            <summary className="cursor-pointer">Public key Ed25519 để quản trị viên đăng ký</summary>
            <pre className="mt-2 whitespace-pre-wrap break-all text-[10px] text-slate-300">{deviceIdentity.publicKeyPem}</pre>
          </details>
        </div>
      )}

      {/* Gate Stats Counter Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="glass-card p-5 rounded-2xl border border-slate-800 space-y-1">
          <span className="text-xs text-slate-400 font-medium">Tổng lượt quét qua cổng</span>
          <div className="text-3xl font-extrabold text-white font-mono">{stats.totalScans}</div>
          <p className="text-[11px] text-slate-500">Bao gồm tất cả cổng soát vé</p>
        </div>

        <div className="glass-card p-5 rounded-2xl border border-slate-800 space-y-1">
          <span className="text-xs text-slate-400 font-medium">Lượt quét hợp lệ (Success)</span>
          <div className="text-3xl font-extrabold text-emerald-400 font-mono">{stats.successCount}</div>
          <p className="text-[11px] text-emerald-500">Khách đã vào sân thành công</p>
        </div>

        <div className="glass-card p-5 rounded-2xl border border-slate-800 space-y-1">
          <span className="text-xs text-slate-400 font-medium">Lượt từ chối / Gian lận</span>
          <div className="text-3xl font-extrabold text-rose-400 font-mono">{stats.rejectedCount}</div>
          <p className="text-[11px] text-rose-500">Vé giả / Hết hạn / Replay</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Left Column: Live Camera & Scanner */}
        <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-white text-lg flex items-center gap-2">
              <Camera className="w-5 h-5 text-indigo-400" /> Quét Trực Tiếp Bằng Camera
            </h3>
            <div className="flex items-center gap-2">
              {isCameraActive && (
                <button
                  onClick={toggleCameraFacing}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs flex items-center gap-1 transition-colors"
                  title="Đổi Camera Trước / Sau"
                >
                  <FlipHorizontal className="w-4 h-4" />
                </button>
              )}
              {isOfflineMode && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold">
                  OFFLINE ENGINE
                </span>
              )}
            </div>
          </div>

          {/* Camera Viewport */}
          <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 flex flex-col items-center justify-center min-h-[280px]">
            <div id="camera-reader-viewport" className="w-full max-w-[360px]" />

            {!isCameraActive && (
              <div className="p-6 text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center mx-auto text-indigo-400">
                  <Camera className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-bold text-white text-sm">Camera Quét Vé Trực Tiếp</h4>
                  <p className="text-xs text-slate-400 max-w-xs">
                    Mở camera trên điện thoại hoặc webcam máy tính để nhân viên tự động quét mã QR vé của người tham dự.
                  </p>
                </div>
                <button
                  onClick={startCamera}
                  className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 transition-all hover:scale-105"
                >
                  Bật Camera Quét Live
                </button>
              </div>
            )}

            {isCameraActive && (
              <div className="p-3 w-full bg-slate-900/90 backdrop-blur-md flex items-center justify-between border-t border-slate-800">
                <div className="flex items-center gap-2 text-xs text-emerald-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                  <span className="font-semibold">Camera đang quét trực tiếp...</span>
                </div>
                <button
                  onClick={stopCamera}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-xs font-semibold flex items-center gap-1.5"
                >
                  <CameraOff className="w-3.5 h-3.5" /> Tắt Camera
                </button>
              </div>
            )}
          </div>

          {cameraError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{cameraError}</span>
            </div>
          )}

          {/* Gate Selection & Manual Paste Fallback */}
          <form onSubmit={handleManualSubmit} className="space-y-3 pt-3 border-t border-slate-800 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-slate-300">Vị trí Cổng (Gate Scanner ID):</label>
              <select
                value={eventId && gateId ? `${eventId}:${gateId}` : ""}
                onChange={(e) => {
                  const assignment = assignments.find((item) => `${item.eventId}:${item.gateId}` === e.target.value);
                  if (assignment) { setEventId(assignment.eventId); setGateId(assignment.gateId); }
                }}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white font-semibold outline-none focus:border-indigo-500"
              >
                {assignments.length === 0 && <option value="">Chưa có phân công</option>}
                {assignments.map((assignment) => (
                  <option key={`${assignment.eventId}:${assignment.gateId}`} value={`${assignment.eventId}:${assignment.gateId}`}>
                    {assignment.eventName} — {assignment.gateId}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-400">Hoặc Dán chuỗi QR Payload (Thử nghiệm bằng bàn phím):</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder='{"t":"tck-xxx","c":"TKT-xxx",...}'
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={scanning || !qrInput.trim()}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white font-semibold"
                >
                  Xác thực
                </button>
              </div>
            </div>
          </form>

          {/* Scan Result Feedback Banner */}
          {scanResult && (
            <div
              className={`p-5 rounded-2xl border text-sm space-y-2 animate-in fade-in duration-300 ${
                scanResult.success
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                  : "bg-rose-500/10 border-rose-500/30 text-rose-300"
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-base">
                {scanResult.success ? (
                  <>
                    <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                    <span>HỢP LỆ - MỜI VÀO CỔNG {scanResult.isOffline && "(Đã lưu Offline)"}</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-6 h-6 text-rose-400 shrink-0" />
                    <span>TỪ CHỐI VÉ - KHÔNG HỢP LỆ</span>
                  </>
                )}
              </div>

              {scanResult.success ? (
                <div className="text-xs space-y-1.5 text-slate-300 pt-2 border-t border-emerald-500/20">
                  <div className="flex justify-between">
                    <span>Mã vé:</span>
                    <strong className="text-white font-mono">{scanResult.ticketCode}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Người tham dự:</span>
                    <strong className="text-white">{scanResult.attendeeName}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Sự kiện:</span>
                    <span className="text-slate-200">{scanResult.eventName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Thời gian quét:</span>
                    <span className="text-emerald-400 font-mono">{new Date(scanResult.scannedAt).toLocaleTimeString("vi-VN")}</span>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-rose-300 pt-2 border-t border-rose-500/20">
                  <strong>Lý do từ chối:</strong> {scanResult.reason}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Live Logs */}
        <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-white text-base flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" /> Nhật ký quét vé thời gian thực
            </h3>
            <button
              onClick={fetchLogsAndStats}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2 overflow-y-auto max-h-[480px] pr-1">
            {recentLogs.length === 0 ? (
              <div className="text-center py-16 text-xs text-slate-500">Chưa có lượt quét nào tại cổng.</div>
            ) : (
              recentLogs.map((log) => (
                <div
                  key={log.id}
                  className={`p-3 rounded-xl border text-xs space-y-1 ${
                    log.result === "SUCCESS"
                      ? "bg-slate-900 border-slate-800"
                      : "bg-rose-950/20 border-rose-500/30"
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-slate-200">{log.attendee_name || "Ẩn danh"}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        log.result === "SUCCESS"
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                          : "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                      }`}
                    >
                      {log.result} {log.is_offline_sync ? "(Offline Sync)" : ""}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-400 font-mono">
                    <span>Mã: {log.ticket_code || "N/A"} ({log.gate_id})</span>
                    <span>{new Date(log.scanned_at).toLocaleTimeString("vi-VN")}</span>
                  </div>
                  {log.reason && (
                    <div className="text-[10px] text-rose-400 italic">
                      Lý do: {log.reason}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
