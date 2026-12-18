import { Navigate, Outlet, useLocation } from "react-router-dom";
import { BrandLoader } from "@/components/ui/logo";
import { homeFor, useAuth, wasLoggedOutOnPurpose } from "@/contexts/AuthContext";
import type { Role } from "@/types";

export function ProtectedRoute({ roles }: { roles: Role[] }) {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <BrandLoader className="min-h-screen bg-surface" />;
  if (!me) return <Navigate to={wasLoggedOutOnPurpose() ? "/login" : `/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!roles.includes(me.user.role)) return <Navigate to={homeFor(me.user.role)} replace />;
  return <Outlet />;
}
