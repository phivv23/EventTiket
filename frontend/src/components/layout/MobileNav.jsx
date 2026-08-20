import React from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import {
  Compass,
  Ticket,
  ShoppingBag,
  QrCode,
  User,
  LayoutDashboard,
} from "lucide-react";

export default function MobileNav() {
  const { user } = useAuth();
  const isOrganizerOrAdmin = user && (user.role === "ORGANIZER" || user.role === "ADMIN");

  const navItems = [
    { to: "/", label: "Khám phá", icon: Compass },
    { to: "/marketplace", label: "Chợ Resale", icon: ShoppingBag },
    ...(user ? [{ to: "/my-tickets", label: "Ví vé", icon: Ticket }] : []),
    ...(isOrganizerOrAdmin ? [{ to: "/dashboard", label: "Quản trị", icon: LayoutDashboard }] : []),
    { to: "/scan", label: "Soát vé", icon: QrCode },
    { to: user ? "/profile" : "/login", label: user ? "Cá nhân" : "Đăng nhập", icon: User },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-950/90 backdrop-blur-xl border-t border-slate-800/80 px-2 py-1.5 shadow-2xl safe-bottom">
      <div className="flex items-center justify-around">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-[10px] font-semibold transition-all duration-200 ${
                  isActive
                    ? "text-indigo-400 font-bold scale-105"
                    : "text-slate-400 hover:text-slate-200"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <div
                    className={`p-1 rounded-lg transition-colors ${
                      isActive ? "bg-indigo-500/15 text-indigo-400" : ""
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="mt-0.5 tracking-tight">{item.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
