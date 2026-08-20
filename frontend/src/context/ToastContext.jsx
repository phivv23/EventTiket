import React, { createContext, useContext, useState, useCallback } from "react";
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from "lucide-react";

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((type, message, duration = 4000) => {
    const id = Date.now() + Math.random().toString(36).substr(2, 9);
    setToasts((prev) => [...prev, { id, type, message }]);

    if (duration > 0) {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    }
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = {
    success: (msg, dur) => addToast("success", msg, dur),
    error: (msg, dur) => addToast("error", msg, dur),
    info: (msg, dur) => addToast("info", msg, dur),
    warning: (msg, dur) => addToast("warning", msg, dur),
  };

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {/* Toast Overlay Container */}
      <div className="fixed top-5 right-5 z-[9999] flex flex-col gap-3 max-w-md w-full pointer-events-none px-4">
        {toasts.map((t) => {
          let bgClasses = "bg-slate-900 border-slate-700 text-slate-100";
          let icon = <Info className="w-5 h-5 text-indigo-400 shrink-0" />;

          if (t.type === "success") {
            bgClasses = "bg-emerald-950/90 border-emerald-500/40 text-emerald-100 shadow-emerald-900/30";
            icon = <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />;
          } else if (t.type === "error") {
            bgClasses = "bg-rose-950/90 border-rose-500/40 text-rose-100 shadow-rose-900/30";
            icon = <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />;
          } else if (t.type === "warning") {
            bgClasses = "bg-amber-950/90 border-amber-500/40 text-amber-100 shadow-amber-900/30";
            icon = <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />;
          } else {
            bgClasses = "bg-slate-900/90 border-indigo-500/40 text-slate-100 shadow-indigo-900/30";
            icon = <Info className="w-5 h-5 text-indigo-400 shrink-0" />;
          }

          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start justify-between gap-3 p-4 rounded-2xl border backdrop-blur-xl shadow-2xl transition-all animate-slide-in ${bgClasses}`}
            >
              <div className="flex items-start gap-3">
                {icon}
                <div className="text-sm font-medium leading-snug">{t.message}</div>
              </div>
              <button
                onClick={() => removeToast(t.id)}
                className="text-slate-400 hover:text-white transition-colors p-0.5 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}
