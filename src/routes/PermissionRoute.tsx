import { Navigate, Outlet } from 'react-router-dom';

import { useAuth } from '../components/auth/AuthContext';

export function PermissionRoute({ allow }: { allow: string[] }) {
  const { profile } = useAuth();
  const authorized = profile && allow.every(permission => profile.permissions.includes(permission));
  return authorized ? <Outlet /> : <Navigate to="/access-denied" replace />;
}
