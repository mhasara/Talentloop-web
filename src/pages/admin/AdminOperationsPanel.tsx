import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';

type Summary = {
  ai_runs_24h: number;
  ai_failed_24h: number;
  ai_waiting_for_hr: number;
  admin_runs_failed_24h: number;
  hr_ai_rate_pressure: number;
  hr_assistant_rate_pressure: number;
  recent_security_events: { action: string; entity_type: string; created_at: string }[];
};

const metrics = [
  ['ai_runs_24h', 'AI runs', '24 hours', 'neutral'],
  ['ai_failed_24h', 'Failed AI runs', 'Needs attention', 'danger'],
  ['ai_waiting_for_hr', 'Drafts for HR review', 'Human review queue', 'warning'],
  ['admin_runs_failed_24h', 'Failed admin runs', 'Needs attention', 'danger'],
  ['hr_ai_rate_pressure', 'HR AI users near limit', 'Hourly threshold', 'warning'],
  ['hr_assistant_rate_pressure', 'Assistant users near limit', 'Hourly threshold', 'warning'],
] as const;

export function AdminOperationsPanel() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void supabase.rpc('admin_operational_summary').then(({ data, error: loadError }) => {
      setSummary(data as Summary | null);
      setError(loadError?.message ?? '');
    });
  }, []);

  const missingFunction = error.includes('schema cache') || error.includes('Could not find the function');

  return <>
    <section className="admin-card admin-operations-card">
      <div className="admin-card-heading">
        <div><span className="eyebrow">System health</span><h2>AI and security operations</h2></div>
        <span className={`admin-status ${error ? 'admin-status-warning' : 'admin-status-ready'}`}>{error ? 'Action needed' : 'Live'}</span>
      </div>
      <p>System-wide operational counts. HR remains responsible for reviewing AI drafts and hiring decisions.</p>
      {error && <div role="alert" className="admin-setup-alert"><strong>Operational summary unavailable</strong><span>{missingFunction ? 'Apply the admin operational summary migration, then reload this page.' : error}</span></div>}
      <div className="admin-operations-metrics">
        {metrics.map(([key, label, detail, tone]) => <div className={`admin-operation-metric admin-operation-${tone}`} key={key}>
          <span className="admin-metric-label">{label}</span>
          <strong>{summary?.[key] ?? '...'}</strong>
          <small>{detail}</small>
        </div>)}
      </div>
    </section>
    <section className="admin-card">
      <div className="admin-card-heading"><div><span className="eyebrow">Accountability</span><h2>Recent security events</h2></div></div>
      {summary?.recent_security_events?.length ? summary.recent_security_events.map((event, index) => <div className="hr-list-row" key={`${event.created_at}-${index}`}><strong>{event.action.replaceAll('_', ' ')}</strong><span>{event.entity_type} · {new Date(event.created_at).toLocaleString()}</span></div>) : <p className="admin-empty-state">No matching security events recorded.</p>}
      <Link to="/admin/audit-logs">View audit logs</Link>
    </section>
  </>;
}
