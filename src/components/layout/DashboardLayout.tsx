import type { PropsWithChildren } from 'react';
import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { adminNavigation } from '../../lib/admin-navigation';
import { hrNavigation } from '../../lib/hr-navigation';
import { roleLabel } from '../../lib/roles';
import { useAuth } from '../auth/AuthContext';
import { LogoutButton } from '../auth/LogoutButton';
import './dashboard-modern.css';
import '../../redesign.css';

function MenuIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
}

const interviewerNavigation = [
  { title: 'Dashboard', path: '/interviewer/dashboard' },
  { title: 'Availability', path: '/interviewer/availability' },
] as const;

export function DashboardLayout({ children }: PropsWithChildren) {
  const { profile } = useAuth();
  const location = useLocation();
  const can = (permission: string) => profile?.permissions.includes(permission) ?? false;
  const [navigationOpen, setNavigationOpen] = useState(false);
  const roleClass = profile?.role.toLowerCase().replaceAll('_', '-') ?? 'staff';
  const pageLinks: Array<readonly [string, string]> = [
    ...adminNavigation.flatMap(group => [...group.links]),
    ...hrNavigation.flatMap(group => group.path ? [[group.title, group.path] as const] : [...(group.links ?? [])]),
  ];
  const currentPage = pageLinks.find(([, path]) => path === location.pathname)?.[0]
    ?? location.pathname.split('/').filter(Boolean).at(-1)?.replaceAll('-', ' ') ?? 'Overview';

  const closeNavigation = () => setNavigationOpen(false);
  const navigation = can('admin.workspace.access')
    ? adminNavigation.map((group, index) => <div className="nav-group" key={index}>
        {group.title && <span className="nav-group-title">{group.title}</span>}
        {group.links.map(([title, path]) => <NavLink key={path} end to={path} onClick={closeNavigation}><i aria-hidden="true" />{title}</NavLink>)}
      </div>)
    : can('hr.workspace.access')
          ? hrNavigation.map(group => group.path
          ? <NavLink key={group.path} end={group.path !== '/hr/jobs'} to={group.path} onClick={closeNavigation}><i aria-hidden="true" />{group.title}</NavLink>
          : <div className="nav-group" key={group.title}>
              <span className="nav-group-title">{group.title}</span>
              {group.links?.map(([title, path]) => <NavLink key={`${group.title}-${title}`} end={path !== '/hr/jobs' && path !== '/hr/applications'} to={path} onClick={closeNavigation}><i aria-hidden="true" />{title}</NavLink>)}
            </div>)
      : can('interviewer.workspace.access')
        ? interviewerNavigation.map(item => <NavLink key={item.path} end to={item.path} onClick={closeNavigation}><i aria-hidden="true" />{item.title}</NavLink>)
        : null;

  return <div className={`app-shell dashboard-modern role-${roleClass}${navigationOpen ? ' navigation-open' : ''}`}>
    <button className="navigation-scrim" aria-label="Close navigation" onClick={closeNavigation} />
    <aside className="sidebar">
      <div className="sidebar-brand"><span className="mini-mark" aria-hidden="true">∞</span><strong>Recruitment System</strong></div>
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
        <div className="workspace-context"><span>{profile && roleLabel(profile.role)} workspace</span><strong>{currentPage}</strong></div>
        <div className="workspace-topbar-actions"><span className="workspace-live"><i /> Workspace</span><Link to="/careers" className="workspace-careers-link">View careers <span aria-hidden="true">↗</span></Link></div>
      </div>
      <div className="workspace-content">{children}</div>
    </main>
  </div>;
}
