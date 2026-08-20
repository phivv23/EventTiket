import React, { Suspense, lazy } from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { AuthProvider } from "./hooks/useAuth";
import { ToastProvider } from "./context/ToastContext";
import Navbar from "./components/layout/Navbar";
import Footer from "./components/layout/Footer";
import MobileNav from "./components/layout/MobileNav";
import PageSkeleton from "./components/layout/PageSkeleton";
import ProtectedRoute from "./components/ProtectedRoute";

// On-demand Async Lazy Loading for Zero Initial Bundle Bloat
const HomePage = lazy(() => import("./pages/HomePage"));
const EventDetailPage = lazy(() => import("./pages/EventDetailPage"));
const MyTicketsPage = lazy(() => import("./pages/MyTicketsPage"));
const MarketplacePage = lazy(() => import("./pages/MarketplacePage"));
const ScanCheckinPage = lazy(() => import("./pages/ScanCheckinPage"));
const OrganizerDashboardPage = lazy(() => import("./pages/OrganizerDashboardPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const LegalPage = lazy(() => import("./pages/LegalPage"));
const AccountSecurityPage = lazy(() => import("./pages/AccountSecurityPage"));

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Router>
          <div className="min-h-screen flex flex-col justify-between bg-slate-950 text-slate-100 selection:bg-indigo-500 selection:text-white pb-16 md:pb-0">
            <div>
              <Navbar />
              <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                <Suspense fallback={<PageSkeleton />}>
                  <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/events/:id" element={<EventDetailPage />} />
                    <Route path="/my-tickets" element={<ProtectedRoute><MyTicketsPage /></ProtectedRoute>} />
                    <Route path="/marketplace" element={<MarketplacePage />} />
                    <Route path="/scan" element={<ProtectedRoute requiredRoles={["STAFF", "ORGANIZER", "ADMIN"]}><ScanCheckinPage /></ProtectedRoute>} />
                    <Route path="/dashboard" element={<ProtectedRoute requiredRoles={["ORGANIZER", "ADMIN"]}><OrganizerDashboardPage /></ProtectedRoute>} />
                    <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/verify-email" element={<AccountSecurityPage action="verify" />} />
                    <Route path="/forgot-password" element={<AccountSecurityPage action="forgot" />} />
                    <Route path="/resend-verification" element={<AccountSecurityPage action="resend" />} />
                    <Route path="/reset-password" element={<AccountSecurityPage action="reset" />} />
                    <Route path="/terms" element={<LegalPage document="terms" />} />
                    <Route path="/privacy" element={<LegalPage document="privacy" />} />
                    <Route path="/resale-refund-policy" element={<LegalPage document="resale" />} />
                  </Routes>
                </Suspense>
              </main>
            </div>
            <Footer />
            <MobileNav />
          </div>
        </Router>
      </ToastProvider>
    </AuthProvider>
  );
}
