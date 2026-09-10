import type { PropsWithChildren } from 'react';
import { NavLink } from 'react-router-dom';

import { useAuth } from '../auth/AuthContext';
import { LogoutButton } from '../auth/LogoutButton';

export function DashboardLayout({ children }: PropsWithChildren) {
  const { profile } = useAuth();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand"><span className="mini-mark">∞</span> Recruitment System</div>
        <nav>
          <NavLink to={`/${profile?.role.toLowerCase()}`}>Overview</NavLink>
          {profile?.role === 'HR' && <NavLink to="/hr/staff">Staff accounts</NavLink>}
        </nav>
        <div className="sidebar-user">
          <span className="avatar">{profile?.full_name.charAt(0).toUpperCase()}</span>
          <span><strong>{profile?.full_name}</strong><small>{profile?.role}</small></span>
          <LogoutButton />
        </div>
      </aside>
      <main className="workspace">{children}</main>
    </div>
  );
}
