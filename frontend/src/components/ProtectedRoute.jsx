import { Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import PageSkeleton from "./layout/PageSkeleton";

/**
 * Route guard component.
 * @param {object} props
 * @param {React.ReactNode} props.children - The protected page component
 * @param {string[]} [props.requiredRoles] - If provided, user must have one of these roles
 * @param {string} [props.redirectTo] - Where to redirect if unauthorized (default: /login)
 */
export default function ProtectedRoute({ children, requiredRoles, redirectTo = "/login" }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <PageSkeleton />;
  }

  if (!user) {
    return <Navigate to={redirectTo} replace />;
  }

  if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return children;
}
