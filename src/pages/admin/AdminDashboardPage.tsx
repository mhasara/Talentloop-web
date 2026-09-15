import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { useAuth } from '../../components/auth/AuthContext';
import { supabase } from '../../lib/supabase';

type Activity = { id: string; action: string; entity_type: string; created_at: string };
export function AdminDashboardPage() {
  const { profile } = useAuth();
  const [counts, setCounts] = useState<number[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  /* oxlint-disable react/set-state-in-effect -- dashboard data comes from Supabase. */
  useEffect(() => {
    let ignore = false;
    setLoading(true); setError('');
    void Promise.all([
      supabase.from('staff_profiles').select('user_id', { count: 'exact', head: true }).eq('is_active', true),
      supabase.from('staff_profiles').select('user_id', { count: 'exact', head: true }).eq('is_active', false),
      supabase.from('admin_configuration').select('id', { count: 'exact', head: true }).eq('kind', 'department').eq('archived', false),
      supabase.from('admin_configuration').select('id', { count: 'exact', head: true }).eq('kind', 'workflow').eq('archived', false),
      supabase.from('audit_logs').select('id,action,entity_type,created_at').order('created_at', { ascending: false }).order('id').limit(5),
    ]).then(results => {
      if (ignore) return;
      setError(results.find(result => result.error)?.error?.message ?? '');
      setCounts(results.slice(0, 4).map(result => result.count ?? 0));
      setActivity((results[4].data ?? []) as Activity[]); setLoading(false);
    });
    return () => { ignore = true; };
  }, [revision]);
  /* oxlint-enable react/set-state-in-effect */
  return <DashboardLayout>
    <header className="workspace-header"><span className="eyebrow">Administration</span><h1>Admin Dashboard</h1><p>Welcome, {profile?.full_name}. Manage staff access and the main recruitment setup.</p></header>
    <div className="overview-actions"><Link className="primary-link" to="/admin/users">Manage staff access</Link><button disabled={loading} onClick={() => setRevision(value => value + 1)}>Refresh overview</button></div>
    {error && <p className="error-banner" role="alert">Dashboard data is unavailable: {error}</p>}
    <section className="metric-grid" aria-label="Current organization totals">{['Active staff', 'Suspended accounts', 'Departments', 'Workflow templates'].map((label, index) => <article key={label} className="metric-card"><span>{label}</span><strong>{loading || error ? '—' : counts[index]}</strong><small>{loading ? 'Loading...' : error ? 'Unavailable' : 'Current database total'}</small></article>)}</section>
    <section className="admin-card attention-card"><div><span className="eyebrow">Setup checklist</span><h2>Build a reliable hiring foundation</h2></div><div className="setup-items"><Link to="/admin/departments">{!loading && !error && counts[2] > 0 ? '✓' : '1.'} Maintain your departments</Link><Link to="/admin/workflows">{!loading && !error && counts[3] > 0 ? '✓' : '2.'} Define recruitment stages</Link><Link to="/admin/users">3. Review staff access</Link></div></section>
    <section className="task-grid admin-module-grid"><Link className="task-tile" to="/admin/users"><span>Access</span><h2>Staff Accounts</h2><p>Create staff invitations, assign roles and activate or suspend accounts.</p><strong className="tile-action">Open →</strong></Link><Link className="task-tile" to="/admin/departments"><span>Organization</span><h2>Departments</h2><p>Maintain the department list used by recruitment.</p><strong className="tile-action">Open →</strong></Link><Link className="task-tile" to="/admin/workflows"><span>Recruitment</span><h2>Workflow Templates</h2><p>Define the main stages used in recruitment workflows.</p><strong className="tile-action">Open →</strong></Link><Link className="task-tile" to="/admin/interview-templates"><span>Interviews</span><h2>Interview Templates</h2><p>Maintain standard interview questions and score guidance.</p><strong className="tile-action">Open →</strong></Link></section>
    <section className="admin-card recent-activity"><div className="section-heading"><h2>Recent activity</h2><Link to="/admin/audit-logs">View audit history</Link></div>{loading ? <p role="status">Loading activity...</p> : error ? <p>Activity unavailable. Refresh to retry.</p> : activity.length === 0 ? <p>No administration activity yet.</p> : activity.map(item => <div className="activity-row" key={item.id}><span><strong>{item.action.toLowerCase().replaceAll('_', ' ')}</strong><small>{item.entity_type}</small></span><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time></div>)}</section>
    <div className="admin-notice"><strong>Admin responsibility</strong><p>Admin manages system access and shared configuration. HR and Recruiters handle hiring requests, vacancies and candidate decisions.</p></div>
  </DashboardLayout>;
}
