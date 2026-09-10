import { Navigate, Outlet } from 'react-router-dom';

import { useAuth } from '../components/auth/AuthContext';
import type { AppRole } from '../components/auth/AuthContext';

export function RoleRoute({ allow }: { allow: AppRole[] }) {
  const { profile } = useAuth();
  return profile && allow.includes(profile.role) ? <Outlet /> : <Navigate to="/access-denied" replace />;
}
