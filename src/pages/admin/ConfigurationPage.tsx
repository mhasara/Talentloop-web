import { formSchemas } from '../../lib/admin-navigation';
import { RunControls } from './RunControls';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { adminModules, saveConfiguration } from '../../lib/admin';
import type { ConfigKind, Configuration } from '../../lib/admin';
import { supabase } from '../../lib/supabase';

type Stage = { name: string; days: number };
const defaultStages = (): Stage[] => [{ name: 'Application review', days: 5 }, { name: 'Interview', days: 7 }, { name: 'Human decision', days: 3 }];
export function ConfigurationPage({ kind }: { kind: ConfigKind }) {
  const module = adminModules.find(item => item.kind === kind)!;
  const schema = formSchemas.find(item => item.kind === kind);
  const defaults = () => Object.fromEntries((schema?.fields ?? []).map(field => [field.key, field.default]));
  const [dynamic, setDynamic] = useState<Record<string, unknown>>(defaults);
  const [records, setRecords] = useState<Configuration[]>([]);
  const [editing, setEditing] = useState<Configuration | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [stages, setStages] = useState<Stage[]>(defaultStages);
  const [trigger, setTrigger] = useState('stage_overdue');
  const [action, setAction] = useState('notify_owner');
  const [days, setDays] = useState(kind === 'retention' ? 365 : 3);
  const [domain, setDomain] = useState('candidate');
  const [task, setTask] = useState('resume_analysis');
  const [archived, setArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [count, setCount] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');

  /* oxlint-disable react/set-state-in-effect -- synchronize a paginated remote directory. */
  useEffect(() => {
    let ignore = false;
    setLoading(true); setLoadError('');
    const timer = window.setTimeout(() => {
      let query = supabase.from('admin_configuration').select('*', { count: 'exact' }).eq('kind', kind).eq('archived', archived);
      if (search.trim()) query = query.ilike('name', `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`);
      void query.order('updated_at', { ascending: false }).order('id').range(page * 20, page * 20 + 19).then(result => {
        if (ignore) return;
        setRecords((result.data ?? []) as Configuration[]); setCount(result.count ?? 0);
        setLoadError(result.error?.message ?? ''); setLoading(false);
      });
    }, 200);
    return () => { ignore = true; window.clearTimeout(timer); };
  }, [kind, archived, search, page, revision]);
  /* oxlint-enable react/set-state-in-effect */

  function reset() {
    setDynamic(defaults()); setEditing(null); setName(''); setDescription(''); setStages(defaultStages());
    setTrigger('stage_overdue'); setAction('notify_owner'); setDays(kind === 'retention' ? 365 : 3);
    setDomain('candidate'); setTask('resume_analysis'); setError('');
  }
  function edit(record: Configuration) {
    setDynamic(record.settings); setEditing(record); setName(record.name); setDescription(record.description); setMessage(''); setError('');
    if (kind === 'workflow') setStages(record.settings.stages as Stage[]);
    if (kind === 'automation') { setTrigger(String(record.settings.trigger)); setAction(String(record.settings.action)); setDays(Number(record.settings.after_days)); }
    if (kind === 'retention') { setDomain(String(record.settings.domain)); setDays(Number(record.settings.days)); }
    if (kind === 'agent') setTask(String(record.settings.task));
    document.getElementById('config-name')?.focus();
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    const settings: Record<string, unknown> = kind === 'workflow' ? { stages }
      : kind === 'automation' ? { trigger, after_days: days, action }
      : kind === 'retention' ? { domain, days }
      : kind === 'agent' ? { task, human_review: true } : schema ? dynamic : {};
    try {
      await saveConfiguration({ kind, name: name.trim(), description, settings, id: editing?.id, version: editing?.version, archived: editing?.archived });
      reset(); setMessage('Saved successfully. The change is recorded in audit history.'); setRevision(value => value + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to save. Try again.'); }
    finally { setSaving(false); }
  }
  async function toggleArchive(record: Configuration) {
    setSaving(true); setError(''); setMessage('');
    try {
      await saveConfiguration({ ...record, archived: !record.archived });
      if (editing?.id === record.id) reset();
      setMessage(record.archived ? 'Record restored.' : 'Record archived. Its history is preserved.');
      setRevision(value => value + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update record.'); }
    finally { setSaving(false); }
  }
  return <DashboardLayout>
    <header className="workspace-header"><span className="eyebrow">Administration / Configuration</span><h1>{module.title}</h1><p>{module.description}</p></header>
    {['workflow','retention','agent','automation'].includes(kind) && <div className="admin-notice"><strong>Configuration only</strong><p>{kind === 'workflow' ? 'Templates are saved for future vacancy workflows; no applications are moved by these settings.' : kind === 'retention' ? 'Review expired consent records below. Anonymization is available per expired consent record without a legal hold. Candidate-domain retention awaits candidate intake.' : kind === 'agent' ? 'Define assistance policies here. Enable a runtime configuration to execute an agent from the Runs page. Human review remains mandatory.' : 'Use the rule evaluator below to check matching actions. Recruitment events are not connected yet; evaluation sends no messages.'}</p></div>}
    {message && <p className="success-banner" role="status">{message}</p>}
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="configuration-grid">
      <form className="admin-card invite-form" onSubmit={event => void save(event)}>
        <h2>{editing ? 'Edit record' : 'Create record'}</h2>
        <fieldset disabled={saving} className="config-fields">
          <label>Name<input id="config-name" required minLength={2} maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
          <label>Description<textarea maxLength={2000} rows={3} value={description} onChange={event => setDescription(event.target.value)} /></label>
          {kind === 'workflow' && <div className="stage-editor"><h3>Ordered stages</h3>{stages.map((stage, index) => <div className="stage-row" key={index}>
            <label>Stage {index + 1}<input required minLength={2} maxLength={80} value={stage.name} onChange={event => setStages(values => values.map((value, position) => position === index ? { ...value, name: event.target.value } : value))} /></label>
            <label>Days<input type="number" required min={1} max={365} value={stage.days} onChange={event => setStages(values => values.map((value, position) => position === index ? { ...value, days: Number(event.target.value) } : value))} /></label>
            <button type="button" aria-label={`Remove stage ${index + 1}`} disabled={stages.length <= 2} onClick={() => setStages(values => values.filter((_, position) => position !== index))}>Remove</button>
          </div>)}<button type="button" disabled={stages.length >= 12} onClick={() => setStages(values => [...values, { name: '', days: 5 }])}>Add stage</button></div>}
          {kind === 'automation' && <><label>Trigger<select value={trigger} onChange={event => setTrigger(event.target.value)}><option value="stage_overdue">Stage overdue</option><option value="feedback_missing">Feedback missing</option><option value="offer_pending">Offer pending approval</option><option value="retention_due">Retention review due</option></select></label><label>Action<select value={action} onChange={event => setAction(event.target.value)}><option value="notify_owner">Notify owner</option><option value="create_task">Create task</option><option value="escalate_hr">Escalate to HR</option></select></label></>}
          {kind === 'retention' && <label>Record domain<select value={domain} onChange={event => setDomain(event.target.value)}><option value="candidate">Candidate records</option><option value="talent_pool">Talent pool consent</option><option value="audit">Audit history</option></select></label>}
          {(kind === 'automation' || kind === 'retention') && <label>{kind === 'automation' ? 'Condition: overdue for at least (days)' : 'Review after (days)'}<input type="number" required min={kind === 'retention' ? 30 : 1} max={kind === 'retention' ? 3650 : 365} value={days} onChange={event => setDays(Number(event.target.value))} /></label>}
          {kind === 'agent' && <><label>Assistance task<select value={task} onChange={event => setTask(event.target.value)}><option value="resume_analysis">Resume analysis</option><option value="matching">Requirement matching</option><option value="interview_questions">Interview questions</option><option value="feedback_summary">Feedback summary</option></select></label><p className="field-help">Human review is always required. Provider credentials belong in Supabase secrets.</p></>}
          {schema?.fields.map(field => <label key={field.key}>{field.label}{field.type === 'select' ? <select value={String(dynamic[field.key] ?? field.default)} onChange={event => setDynamic(values => ({ ...values, [field.key]: event.target.value }))}>{field.options?.map(option => <option key={option} value={option}>{option.replaceAll('_',' ')}</option>)}</select> : field.type === 'boolean' ? <select disabled={field.key === 'human_review'} value={String(dynamic[field.key] ?? field.default)} onChange={event => setDynamic(values => ({ ...values, [field.key]: event.target.value === 'true' }))}><option value="false">No</option><option value="true">Yes</option></select> : field.type === 'textarea' ? <textarea required rows={5} minLength={field.min} maxLength={field.max} value={String(dynamic[field.key] ?? field.default)} onChange={event => setDynamic(values => ({ ...values, [field.key]: event.target.value }))} /> : <input required type={field.type === 'number' ? 'number' : 'text'} min={field.min} max={field.max} minLength={field.type === 'text' ? field.min : undefined} maxLength={field.type === 'text' ? field.max : undefined} value={String(dynamic[field.key] ?? field.default)} onChange={event => setDynamic(values => ({ ...values, [field.key]: field.type === 'number' ? Number(event.target.value) : event.target.value }))} />}</label>)}
          <div className="button-row"><button className="primary-button" type="submit">{saving ? 'Saving...' : editing ? 'Save changes' : 'Create record'}</button>{editing && <button type="button" onClick={reset}>Cancel edit</button>}</div>
        </fieldset>
      </form>
      <section className="admin-card"><h2>Directory <span className="count-badge">{count}</span></h2>
        <div className="directory-toolbar"><label>Search by name<input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></label><label>Status<select value={String(archived)} onChange={event => { setArchived(event.target.value === 'true'); setPage(0); }}><option value="false">Active</option><option value="true">Archived</option></select></label><button disabled={loading} onClick={() => setRevision(value => value + 1)}>Refresh</button></div>
        {loadError && <p role="alert" className="error-banner">Unable to load records: {loadError}</p>}
        {loading ? <p role="status">Loading records...</p> : !loadError && records.length === 0 ? <div className="directory-empty"><h3>No {archived ? 'archived' : 'active'} records</h3><p>{search ? 'Try another search.' : 'Create your first record using the form.'}</p></div> : !loadError && <div className="config-records">{records.map(record => <article key={record.id} className="config-record"><div><h3>{record.name}</h3><p>{record.description || 'No description provided.'}</p><small>Updated {new Date(record.updated_at).toLocaleString()} · Version {record.version}</small></div><div className="button-row"><button disabled={saving} onClick={() => edit(record)}>Edit</button><button disabled={saving} onClick={() => void toggleArchive(record)}>{record.archived ? 'Restore' : 'Archive'}</button></div></article>)}</div>}
        <div className="audit-pagination"><button disabled={loading || page === 0} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page + 1}</span><button disabled={loading || (page + 1) * 20 >= count} onClick={() => setPage(value => value + 1)}>Next</button></div>
      </section>
    </div>
    {['automation','retention','integration'].includes(kind) && <RunControls kind={kind as 'automation' | 'retention' | 'integration'} />}
  </DashboardLayout>;
}

