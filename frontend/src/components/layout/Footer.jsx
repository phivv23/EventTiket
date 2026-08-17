import React from "react";
import { ShieldCheck, Cpu, Lock } from "lucide-react";

export default function Footer() {
  return (
    <footer className="border-t border-slate-800/60 bg-slate-950/80 py-8 mt-16 text-xs text-slate-400">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-indigo-400" />
          <span>VietTicket Chain Architecture v1.1 • Hybrid Web2/Web3 Ticketing Platform</span>
        </div>
        <div className="flex items-center gap-6">
          <span className="flex items-center gap-1"><Cpu className="w-3.5 h-3.5 text-emerald-400" /> Hardhat / EVM</span>
          <span className="flex items-center gap-1"><Lock className="w-3.5 h-3.5 text-amber-400" /> Dynamic TOTP QR</span>
          <span>© 2026 VietTicket. All rights reserved.</span>
        </div>
      </div>
    </footer>
  );
}
