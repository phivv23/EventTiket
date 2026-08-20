import React from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, Cpu, Lock } from "lucide-react";

export default function Footer() {
  return (
    <footer className="border-t border-slate-800/60 bg-slate-950/80 py-8 mt-16 text-xs text-slate-400">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-indigo-400" />
          <span>VietTicket Chain Architecture v1.1 • Hybrid Web2/Web3 Ticketing Platform</span>
        </div>
        <div className="flex flex-col items-center gap-3 md:items-end">
          <nav aria-label="Chính sách" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Link to="/terms" className="hover:text-white transition-colors">Điều khoản</Link>
            <Link to="/privacy" className="hover:text-white transition-colors">Quyền riêng tư</Link>
            <Link to="/resale-refund-policy" className="hover:text-white transition-colors">Chuyển nhượng và hoàn tiền</Link>
          </nav>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <span className="flex items-center gap-1"><Cpu className="w-3.5 h-3.5 text-emerald-400" /> EVM testnet</span>
            <span className="flex items-center gap-1"><Lock className="w-3.5 h-3.5 text-amber-400" /> QR bảo mật</span>
            <span>© 2026 VietTicket.</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
