import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import {
  Ticket,
  ShoppingBag,
  QrCode,
  LogOut,
  BarChart3,
  User,
  ShieldCheck,
} from "lucide-react";

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-50 glass-card border-b border-slate-800/80 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        {/* Logo */}
        <Link to="/" className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-white group">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/25 group-hover:scale-105 transition-transform">
            <Ticket className="w-5 h-5 text-white" />
          </div>
          <div className="flex items-center gap-2">
            <span>Viet<span className="text-indigo-400">Ticket</span></span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Hardhat 31337
            </span>
          </div>
        </Link>

        {/* Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
          <Link to="/" className="hover:text-white transition-colors">
            Sự kiện
          </Link>
          <Link to="/marketplace" className="hover:text-white transition-colors flex items-center gap-1.5">
            <ShoppingBag className="w-4 h-4 text-emerald-400" />
            Marketplace
          </Link>
          {user && (
            <Link to="/my-tickets" className="hover:text-white transition-colors flex items-center gap-1.5">
              <Ticket className="w-4 h-4 text-indigo-400" />
              Vé của tôi
            </Link>
          )}
          {(user?.role === "STAFF" || user?.role === "ADMIN" || user?.role === "ORGANIZER") && (
            <Link to="/scan" className="hover:text-white transition-colors flex items-center gap-1.5 text-amber-400 font-semibold">
              <QrCode className="w-4 h-4" />
              Quét vé Gate
            </Link>
          )}
          {(user?.role === "ORGANIZER" || user?.role === "ADMIN") && (
            <Link to="/dashboard" className="hover:text-white transition-colors flex items-center gap-1.5 text-violet-400 font-semibold">
              <BarChart3 className="w-4 h-4" />
              Dashboard BTC
            </Link>
          )}
        </nav>

        {/* User Profile / Login */}
        <div className="flex items-center gap-3">
          {user ? (
            <div className="flex items-center gap-2">
              <Link
                to="/profile"
                className="flex items-center gap-2.5 p-1.5 sm:px-3 sm:py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors"
                title="Hồ sơ & Hạn mức"
              >
                <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center text-white text-xs font-bold shadow-md shadow-indigo-600/30">
                  {user.fullName?.charAt(0) || "U"}
                </div>
                <div className="hidden sm:flex flex-col text-left text-xs leading-tight">
                  <span className="font-semibold text-slate-200">{user.fullName}</span>
                  <span className="text-[10px] text-indigo-400 font-mono">
                    {user.walletAddress ? `${user.walletAddress.slice(0, 6)}...${user.walletAddress.slice(-4)}` : "Ví Gasless"}
                  </span>
                </div>
              </Link>

              <button
                onClick={() => {
                  logout();
                  navigate("/");
                }}
                className="p-2 rounded-xl bg-slate-900 hover:bg-rose-500/20 hover:text-rose-400 text-slate-400 border border-slate-800 transition-colors"
                title="Đăng xuất"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30 transition-all hover:scale-105"
              >
                Đăng nhập / Đăng ký
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
