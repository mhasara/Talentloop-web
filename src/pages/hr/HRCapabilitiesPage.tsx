import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type Capability = {
  id: string; title: string; business_need: string; urgency: string; status: string;
  target_date: string | null; created_at: string;
  capability_request_skills: { skill_name: string; required_level: number; importance: string }[];
  capability_ai_runs: { id: string; status: string; output: { recommended_path?: string; confidence?: number } | null; created_at: string }[];
};

export function HRCapabilitiesPage() {
  const [items, setItems] = useState<Capability[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState<string>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    let query = supabase.from('capability_requests').select('id,title,business_need,urgency,status,target_date,created_at,capability_request_skills(skill_name,required_level,importance),capability_ai_runs(id,status,output,created_at)').order('created_at', { ascending: false }).limit(100);
    if (filter !== 'ALL') query = query.eq('status', filter);
    const { data, error: loadError } = await query;
    if (loadError) setError(loadError.message); else setItems((data ?? []) as Capability[]);
    setLoading(false);
  }, [filter]);

  useEffect(() => {
    const task = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(task);
  }, [load]);

  async function runAnalysis(requestId: string) {
    setRunning(requestId); setError('');
    const { data, error: functionError } = await supabase.functions.invoke('hr-capability-agent', { body: { requestId } });
    if (functionError || data?.error) setError(data?.error ?? functionError?.message ?? 'AI analysis failed');
    await load(); setRunning(undefined);
  }

  return <DashboardLayout>
    <header className="workspace-header"><span className="eyebrow">Workforce planning</span><h1>Capability requests</h1><p>Review business capability needs, AI recommendations and completed HR decisions.</p></header>
    <div className="overview-actions"><Link className="primary-link" to="/hr/ai-capability">New capability analysis</Link><label className="compact-filter">Status<select value={filter} onChange={event => setFilter(event.target.value)}><option value="ALL">All</option><option>DRAFT</option><option>ANALYZED</option><option>DECIDED</option><option>ARCHIVED</option></select></label><button onClick={() => void load()} disabled={loading}>Refresh</button></div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    <section className="capability-list">
      {loading ? <div className="admin-card directory-empty">Loading capability requests…</div> : items.length === 0 ? <div className="admin-card directory-empty"><h2>No matching requests</h2><p>Create the first capability requirement to begin HR review.</p></div> : items.map(item => {
        const latest = [...item.capability_ai_runs].sort((a,b) => b.created_at.localeCompare(a.created_at))[0];
        return <article className="admin-card capability-row" key={item.id}><div className="capability-row-head"><div><span className={`urgency urgency-${item.urgency.toLowerCase()}`}>{item.urgency}</span><h2>{item.title}</h2></div><span className="count-badge">{item.status}</span></div><p>{item.business_need}</p><div className="skill-chips">{item.capability_request_skills.map(skill => <span key={skill.skill_name}>{skill.skill_name} · L{skill.required_level}</span>)}</div><div className="capability-meta"><span>Created {new Date(item.created_at).toLocaleDateString()}</span>{item.target_date && <span>Target {new Date(`${item.target_date}T00:00:00`).toLocaleDateString()}</span>}{latest?.output?.recommended_path && <strong>{latest.output.recommended_path} · {latest.output.confidence}%</strong>}</div>{item.status !== 'DECIDED' && <button onClick={() => void runAnalysis(item.id)} disabled={running === item.id}>{running === item.id ? 'Analyzing…' : latest ? 'Run analysis again' : 'Run AI analysis'}</button>}</article>;
      })}
    </section>
  </DashboardLayout>;
}
