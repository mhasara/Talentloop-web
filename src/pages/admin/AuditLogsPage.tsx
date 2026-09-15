import { useEffect, useState } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type AuditLog = { id: string; actor_user_id: string | null; action: string; entity_type: string; entity_id: string | null; metadata: Record<string, unknown>; created_at: string };
export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [page, setPage] = useState(0);
  const [count, setCount] = useState(0);
  const [action, setAction] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /* oxlint-disable react/set-state-in-effect -- synchronize the requested audit page with Supabase. */
  useEffect(() => {
    let ignore = false;
    setBusy(true); setError(null);
    let query = supabase.from('audit_logs').select('id,actor_user_id,action,entity_type,entity_id,metadata,created_at', { count: 'exact' });
    if (action) query = query.eq('action', action);
    void query.order('created_at', { ascending: false }).order('id').range(page * 50, page * 50 + 49).then(result => {
      if (ignore) return;
      setLogs((result.data ?? []) as AuditLog[]); setCount(result.count ?? 0);
      setError(result.error?.message ?? null); setBusy(false);
    });
    return () => { ignore = true; };
  }, [page, action, revision]);
  /* oxlint-enable react/set-state-in-effect */
  return <DashboardLayout>
    <header className="workspace-header"><span className="eyebrow">Administration / Accountability</span><h1>Audit history</h1><p>Review staff access and configuration changes. Audit records cannot be edited or removed from the application.</p></header>
    <section className="admin-card">
      <div className="directory-toolbar"><label>Action<select value={action} onChange={event => { setAction(event.target.value); setPage(0); }}><option value="">All actions</option>{['USER_INVITED', 'USER_ROLE_CHANGED', 'USER_ACTIVATED', 'USER_SUSPENDED', 'CONFIG_CREATED', 'CONFIG_UPDATED', 'CONFIG_ARCHIVED'].map(value => <option key={value} value={value}>{value.toLowerCase().replaceAll('_', ' ')}</option>)}</select></label><button disabled={busy} onClick={() => setRevision(value => value + 1)}>Refresh</button><span>{count} events</span></div>
      {error && <p className="error-banner" role="alert">{error}</p>}
      {busy ? <p role="status">Loading audit history...</p> : !error && <>
        {logs.length === 0 && <p className="directory-empty">No matching activity.</p>}
        {logs.length > 0 && <div className="table-scroll"><table><thead><tr><th>Time</th><th>Action</th><th>Actor</th><th>Record</th><th>Changes</th></tr></thead><tbody>{logs.map(log => <tr key={log.id}><td>{new Date(log.created_at).toLocaleString()}</td><td>{log.action.toLowerCase().replaceAll('_', ' ')}</td><td><code>{log.actor_user_id ?? 'System'}</code></td><td>{log.entity_type}<br /><code>{log.entity_id}</code></td><td><details><summary>View changes</summary><pre className="audit-json">{JSON.stringify(log.metadata, null, 2)}</pre></details></td></tr>)}</tbody></table></div>}
      </>}
      <div className="audit-pagination"><button disabled={busy || page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1}</span><button disabled={busy || (page + 1) * 50 >= count} onClick={() => setPage(page + 1)}>Next</button></div>
    </section>
  </DashboardLayout>;
}
