import React, { createContext, useContext, useState, useEffect } from "react";
import api from "../services/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("vietticket_user");
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function checkAuth() {
      const token = localStorage.getItem("vietticket_token");
      if (token) {
        try {
          const res = await api.get("/auth/me");
          setUser(res.data);
          localStorage.setItem("vietticket_user", JSON.stringify(res.data));
        } catch (_) {
          logout();
        }
      }
      setLoading(false);
    }
    checkAuth();
  }, []);

  const login = async (email, password) => {
    const res = await api.post("/auth/login", { email, password });
    localStorage.setItem("vietticket_token", res.data.token);
    if (res.data.refreshToken) {
      localStorage.setItem("vietticket_refresh_token", res.data.refreshToken);
    }
    localStorage.setItem("vietticket_user", JSON.stringify(res.data.user));
    setUser(res.data.user);
    return res.data.user;
  };

  const register = async ({ email, password, fullName, phone, role = "CUSTOMER" }) => {
    const res = await api.post("/auth/register", { email, password, fullName, phone, role });
    localStorage.setItem("vietticket_token", res.data.token);
    if (res.data.refreshToken) {
      localStorage.setItem("vietticket_refresh_token", res.data.refreshToken);
    }
    localStorage.setItem("vietticket_user", JSON.stringify(res.data.user));
    setUser(res.data.user);
    return res.data.user;
  };

  const logout = () => {
    localStorage.removeItem("vietticket_token");
    localStorage.removeItem("vietticket_refresh_token");
    localStorage.removeItem("vietticket_user");
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
