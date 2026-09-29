import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type Counts = { requests: number; vacancies: number; applications: number; interviews: number };
type RecentRequest = { id: string; title: string; department: string; application_deadline: string; status: string };

function statusLabel(value: string) {
  return value === 'PENDING_APPROVAL' ? 'Awaiting approval' : value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ');
}

export function HRDashboardPage() {
  const [counts, setCounts] = useState<Counts>({ requests: 0, vacancies: 0, applications: 0, interviews: 0 });
  const [requests, setRequests] = useState<RecentRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [requestCount, vacancyCount, applicationCount, interviewCount, recent] = await Promise.all([
          supabase.from('hiring_requests').select('*', { count: 'exact', head: true }).eq('status', 'PENDING_APPROVAL'),
          supabase.from('vacancies').select('*', { count: 'exact', head: true }).eq('status', 'OPEN'),
          supabase.from('applications').select('*', { count: 'exact', head: true }).in('stage', ['APPLIED', 'SCREENING']),
          supabase.from('applications').select('*', { count: 'exact', head: true }).eq('stage', 'INTERVIEW'),
          supabase.from('hiring_requests').select('id,title,department,application_deadline,status').order('created_at', { ascending: false }).limit(5),
        ]);
        if (!active) return;
        if ([requestCount, vacancyCount, applicationCount, interviewCount, recent].some(item => item.error)) {
          setError(true);
        } else {
          setCounts({ requests: requestCount.count ?? 0, vacancies: vacancyCount.count ?? 0, applications: applicationCount.count ?? 0, interviews: interviewCount.count ?? 0 });
          setRequests((recent.data ?? []) as RecentRequest[]);
        }
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  return <DashboardLayout><div className="hr-overview">
    <header className="hr-page-heading">
      <div className="workspace-header"><span className="eyebrow">Your workspace</span><h1>HR overview</h1><p>Keep track of hiring and take the next step.</p></div>
      <Link className="primary-link" to="/hr/hiring-requests">Review hiring requests</Link>
    </header>
    {error && <div className="error-banner" role="alert">We could not load your hiring information. <button className="text-button" onClick={() => window.location.reload()}>Try again</button></div>}
    <section className="hr-overview-stats" aria-label="Hiring overview" aria-busy={loading}>
      <Stat label="Awaiting approval" value={counts.requests} unavailable={error} loading={loading} to="/hr/hiring-requests" />
      <Stat label="Open jobs" value={counts.vacancies} unavailable={error} loading={loading} to="/hr/vacancies" />
      <Stat label="Applications to review" value={counts.applications} unavailable={error} loading={loading} to="/hr/candidates" />
      <Stat label="At interview stage" value={counts.interviews} unavailable={error} loading={loading} to="/hr/candidates" />
    </section>
    <section className="hr-next-section" aria-labelledby="hr-next-title">
      <div className="section-heading"><h2 id="hr-next-title">What would you like to do?</h2></div>
      <div className="hr-quick-actions">
        <Link to="/hr/hiring-requests"><span className="quick-action-number" aria-hidden="true">01</span><h3>Review hiring requests</h3><p>Review the need for a role and approve the next step.</p><span className="quick-action-link">View requests &rarr;</span></Link>
        <Link to="/hr/vacancies"><span className="quick-action-number" aria-hidden="true">02</span><h3>Manage open jobs</h3><p>Create vacancies and keep job details up to date.</p><span className="quick-action-link">View jobs &rarr;</span></Link>
        <Link to="/hr/candidates"><span className="quick-action-number" aria-hidden="true">03</span><h3>Review candidates</h3><p>View applications and follow each candidate's progress.</p><span className="quick-action-link">View candidates &rarr;</span></Link>
      </div>
    </section>
    <section className="admin-card hr-recent" aria-labelledby="recent-requests-title">
      <div className="section-heading"><h2 id="recent-requests-title">Recent hiring requests</h2><Link className="text-link" to="/hr/hiring-requests">View all requests &rarr;</Link></div>
      {loading ? <p className="directory-empty" role="status">Loading hiring requests...</p> : error ? <p className="directory-empty">Hiring requests will appear here when the connection is restored.</p> : requests.length === 0 ? <div className="directory-empty"><h3>No requests awaiting review</h3><p>Hiring Manager submissions will appear here for approval.</p><Link className="text-link" to="/hr/hiring-requests">Review requests &rarr;</Link></div> :
        <div className="table-scroll"><table><thead><tr><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Application deadline</th><th scope="col">Status</th></tr></thead><tbody>{requests.map(item => <tr key={item.id}><td data-label="Role"><Link className="request-title" to="/hr/hiring-requests">{item.title}</Link></td><td data-label="Department">{item.department}</td><td data-label="Deadline">{new Date(`${item.application_deadline}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</td><td data-label="Status"><span className="count-badge">{statusLabel(item.status)}</span></td></tr>)}</tbody></table></div>}
    </section>
  </div></DashboardLayout>;
}

function Stat({ label, value, loading, unavailable, to }: { label: string; value: number; loading: boolean; unavailable: boolean; to: string }) {
  return <Link className="hr-overview-stat" to={to}><span>{label}</span><strong>{loading || unavailable ? '\u2014' : value}</strong><small>{loading ? 'Loading...' : unavailable ? 'Currently unavailable' : 'View details'} <span aria-hidden="true">&rarr;</span></small></Link>;
}
