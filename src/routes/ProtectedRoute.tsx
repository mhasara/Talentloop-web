import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { useAuth } from '../components/auth/AuthContext';

export function ProtectedRoute() {
  const { isLoading, profile, user } = useAuth();
  const location = useLocation();

  if (isLoading) return <div className="route-loading">Loading your workspace…</div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!profile) return <Navigate to="/access-denied" replace />;
  return <Outlet />;
}
