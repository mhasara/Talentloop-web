import type { PropsWithChildren } from 'react';
import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { adminNavigation } from '../../lib/admin-navigation';
import { hrNavigation } from '../../lib/hr-navigation';
import { roleLabel } from '../../lib/roles';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../auth/AuthContext';
import { LogoutButton } from '../auth/LogoutButton';
import './dashboard-modern.css';

function MenuIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
}

function BellIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>;
}

export function DashboardLayout({ children }: PropsWithChildren) {
  const { profile } = useAuth();
  const location = useLocation();
  const can = (permission: string) => profile?.permissions.includes(permission) ?? false;
  const [organization, setOrganization] = useState('Recruitment System');
  const [navigationOpen, setNavigationOpen] = useState(false);
  const roleClass = profile?.role.toLowerCase().replaceAll('_', '-') ?? 'staff';

  useEffect(() => {
    let ignore = false;
    void supabase.rpc('admin_display_settings').then(({ data }) => {
      if (!ignore && data?.organization_name) setOrganization(data.organization_name);
    });
    return () => { ignore = true; };
  }, []);

  const closeNavigation = () => setNavigationOpen(false);
  const roleLinks = profile?.role === 'RECRUITER'
    ? [['Overview', '/recruiter'], ['Candidate pipeline', '/recruiter/pipeline'], ['Notifications', '/notifications']]
    : profile?.role === 'HIRING_MANAGER'
      ? [['Overview', '/hiring_manager'], ['Requests & reviews', '/hiring_manager/workspace'], ['Notifications', '/notifications']]
      : profile?.role === 'INTERVIEWER'
        ? [['Overview', '/interviewer'], ['My interviews', '/interviewer/interviews'], ['Notifications', '/notifications']]
        : profile?.role === 'EMPLOYEE'
          ? [['Overview', '/employee'], ['Notifications', '/notifications']]
          : [];
  const navigation = can('admin.workspace.access')
    ? adminNavigation.map((group, index) => <div className="nav-group" key={index}>
        {group.title && <span className="nav-group-title">{group.title}</span>}
        {group.links.map(([title, path]) => <NavLink key={path} end to={path} onClick={closeNavigation}><i aria-hidden="true" />{title}</NavLink>)}
      </div>)
    : can('hr.workspace.access')
      ? hrNavigation.map(group => group.path
          ? <NavLink key={group.path} end to={group.path} onClick={closeNavigation}><i aria-hidden="true" />{group.title}</NavLink>
          : <details className="nav-section" key={group.title} open={group.links?.some(([, path]) => location.pathname.startsWith(path))}>
              <summary>{group.title}</summary>
              <div>{group.links?.map(([title, path]) => <NavLink key={`${group.title}-${title}`} to={path} onClick={closeNavigation}><i aria-hidden="true" />{title}</NavLink>)}</div>
            </details>)
      : <>{roleLinks.map(([title, path], index) => <NavLink key={path} end={index === 0} to={path} onClick={closeNavigation}><i aria-hidden="true" />{title}</NavLink>)}</>;

  return <div className={`app-shell dashboard-modern role-${roleClass}${navigationOpen ? ' navigation-open' : ''}`}>
    <button className="navigation-scrim" aria-label="Close navigation" onClick={closeNavigation} />
    <aside className="sidebar">
      <div className="sidebar-brand"><span className="mini-mark" aria-hidden="true">∞</span><span><strong>{organization}</strong><small>Talent workspace</small></span></div>
      <nav aria-label="Main navigation">{navigation}</nav>
      <div className="sidebar-user">
        <span className="avatar">{profile?.full_name.charAt(0).toUpperCase()}</span>
        <span><strong>{profile?.full_name}</strong><small>{profile && roleLabel(profile.role)}</small></span>
        <LogoutButton />
      </div>
    </aside>
    <main className="workspace">
      <div className="workspace-topbar">
        <button className="navigation-toggle" aria-label="Open navigation" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(value => !value)}><MenuIcon /></button>
        <div className="workspace-context"><span>Workspace</span><strong>{profile && roleLabel(profile.role)}</strong></div>
        <div className="topbar-actions"><span className="system-status"><i /> Human-led workspace</span><Link className="notification-link" to="/notifications" aria-label="Notifications"><BellIcon /></Link></div>
      </div>
      <div className="workspace-content">{children}</div>
    </main>
  </div>;
}
