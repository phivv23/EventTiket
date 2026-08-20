import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import api from "../services/api";

export default function AccountSecurityPage({ action }) {
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState(action === "verify" ? "Đang xác minh..." : "");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (action !== "verify") return;
    const token = params.get("token");
    if (!token) {
      setStatus("Liên kết xác minh không hợp lệ.");
      return;
    }
    api.post("/auth/verify-email", { token })
      .then(() => setStatus("Email đã được xác minh. Bạn có thể đăng nhập."))
      .catch((error) => setStatus(error.message || "Không thể xác minh email."));
  }, [action, params]);

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      if (action === "forgot" || action === "resend") {
        await api.post(action === "forgot" ? "/auth/forgot-password" : "/auth/resend-verification", { email });
        setStatus(action === "forgot"
          ? "Nếu email tồn tại, hệ thống đã gửi liên kết đặt lại mật khẩu."
          : "Nếu tài khoản chưa xác minh tồn tại, hệ thống đã gửi lại email kích hoạt.");
      } else if (action === "reset") {
        await api.post("/auth/reset-password", { token: params.get("token"), password });
        setStatus("Mật khẩu đã được cập nhật và các phiên đăng nhập cũ đã bị thu hồi.");
      }
    } catch (error) {
      setStatus(error.message || "Thao tác thất bại.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-3xl border border-slate-800 bg-slate-900/70 p-6">
      <h1 className="text-xl font-bold text-white">
        {action === "verify" ? "Xác minh email" : action === "forgot" ? "Quên mật khẩu" : action === "resend" ? "Gửi lại email xác minh" : "Đặt lại mật khẩu"}
      </h1>
      {action !== "verify" && (
        <form onSubmit={submit} className="mt-5 space-y-4">
          {action === "forgot" || action === "resend" ? (
            <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email tài khoản" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" />
          ) : (
            <input type="password" required minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mật khẩu mới, tối thiểu 10 ký tự" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3" />
          )}
          <button disabled={loading} className="w-full rounded-xl bg-indigo-600 py-3 font-semibold text-white disabled:opacity-50">
            {loading ? "Đang xử lý..." : "Xác nhận"}
          </button>
        </form>
      )}
      {status && <p className="mt-5 rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-slate-300">{status}</p>}
      <Link to="/login" className="mt-5 block text-center text-sm text-indigo-300">Quay lại đăng nhập</Link>
    </div>
  );
}
