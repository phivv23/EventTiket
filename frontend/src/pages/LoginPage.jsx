import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../context/ToastContext";
import { Ticket, UserPlus, LogIn, Building2, User } from "lucide-react";

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("CUSTOMER"); // "CUSTOMER" | "ORGANIZER"

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mode === "login") {
        const loggedUser = await login(email, password);
        toast.success(`Chào mừng trở lại, ${loggedUser.fullName || loggedUser.email}!`);
        if (loggedUser?.role === "ORGANIZER" || loggedUser?.role === "ADMIN") {
          navigate("/dashboard");
        } else {
          navigate("/my-tickets");
        }
      } else {
        if (!fullName.trim()) throw new Error("Vui lòng nhập họ và tên");
        const newUser = await register({ email, password, fullName, phone, role });
        toast.success("Đăng ký tài khoản và khởi tạo ví Web3 thành công!");
        if (newUser?.role === "ORGANIZER") {
          navigate("/dashboard");
        } else {
          navigate("/my-tickets");
        }
      }
    } catch (err) {
      const errMsg = err.response?.data?.message || err.response?.data?.error || err.message || "Thao tác thất bại";
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-8 space-y-6">
      <div className="text-center space-y-2">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/25 mx-auto">
          <Ticket className="w-6 h-6 text-white" />
        </div>
        <h1 className="text-2xl font-extrabold text-white">
          {mode === "login" ? "Đăng nhập VietTicket" : "Đăng ký tài khoản VietTicket"}
        </h1>
        <p className="text-xs text-slate-400">
          Trải nghiệm Web3 ẩn (Account Abstraction): Ví Custodial Gasless tạo tự động.
        </p>
      </div>

      <div className="glass-card p-6 rounded-3xl border border-slate-800 space-y-5">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-900 border border-slate-800 text-xs font-bold">
          <button
            type="button"
            onClick={() => { setMode("login"); setError(null); }}
            className={`py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              mode === "login" ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30" : "text-slate-400 hover:text-white"
            }`}
          >
            <LogIn className="w-3.5 h-3.5" /> Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => { setMode("register"); setError(null); }}
            className={`py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              mode === "register" ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30" : "text-slate-400 hover:text-white"
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" /> Đăng ký mới
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {mode === "register" && (
            <>
              {/* Role Selection */}
              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Loại tài khoản:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole("CUSTOMER")}
                    className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                      role === "CUSTOMER"
                        ? "bg-indigo-600/20 border-indigo-500 text-white"
                        : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <User className="w-3.5 h-3.5 text-indigo-400" />
                    Khán giả / Mua vé
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole("ORGANIZER")}
                    className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                      role === "ORGANIZER"
                        ? "bg-indigo-600/20 border-indigo-500 text-white"
                        : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5 text-violet-400" />
                    Ban tổ chức (BTC)
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Họ và tên đầy đủ:</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Hoàng Minh Đức hoặc Tên Công Ty / BTC"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-300">Số điện thoại:</label>
                <input
                  type="tel"
                  placeholder="Ví dụ: 0987654321"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-sm outline-none focus:border-indigo-500 font-mono"
                />
              </div>
            </>
          )}

          <div className="space-y-1">
            <label className="font-semibold text-slate-300">Email:</label>
            <input
              type="email"
              required
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-sm outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-300">Mật khẩu:</label>
            <input
              type="password"
              required
              placeholder="Tối thiểu 10 ký tự"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-sm outline-none focus:border-indigo-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm shadow-lg shadow-indigo-600/30 transition-all hover:scale-[1.02]"
          >
            {loading ? "Đang xử lý..." : mode === "login" ? "Đăng nhập ngay" : "Tạo tài khoản & Sinh ví Web3"}
          </button>
        </form>
      </div>
    </div>
  );
}
