import type { PropsWithChildren } from 'react';
import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { adminNavigation } from '../../lib/admin-navigation';
import { hrNavigation } from '../../lib/hr-navigation';
import { roleLabel, rolePath } from '../../lib/roles';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../auth/AuthContext';
import { LogoutButton } from '../auth/LogoutButton';

export function DashboardLayout({ children }: PropsWithChildren) {
  const { profile } = useAuth();
  const [organization, setOrganization] = useState('Recruitment System');
  useEffect(() => { let ignore = false; void supabase.rpc('admin_display_settings').then(({ data }) => { if (!ignore && data?.organization_name) setOrganization(data.organization_name); }); return () => { ignore = true; }; }, []);
  return <div className={`app-shell${profile?.role==='HR_MANAGER'?' role-hr':''}`}><aside className="sidebar"><div className="sidebar-brand"><span className="mini-mark">∞</span>{organization}</div><nav aria-label="Main navigation">
    {profile?.role === 'SUPER_ADMIN' ? adminNavigation.map((group, index) => <div className="nav-group" key={index}>{group.title && <span className="nav-group-title">{group.title}</span>}{group.links.map(([title, path]) => <NavLink key={path} end to={path}>{title}</NavLink>)}</div>) : profile?.role === 'HR_MANAGER' ? hrNavigation.map(group=>group.path?<NavLink key={group.path} end to={group.path}>{group.title}</NavLink>:<details className="nav-section" key={group.title}><summary>{group.title}</summary><div>{group.links?.map(([title,path])=><NavLink key={`${group.title}-${title}`} to={path}>{title}</NavLink>)}</div></details>) : <><NavLink end to={profile?rolePath(profile.role):'/'}>Overview</NavLink><NavLink to="/notifications">Notifications</NavLink></>}
  </nav><div className="sidebar-user"><span className="avatar">{profile?.full_name.charAt(0).toUpperCase()}</span><span><strong>{profile?.full_name}</strong><small>{profile && roleLabel(profile.role)}</small></span><LogoutButton /></div></aside><main className="workspace">{children}</main></div>;
}
