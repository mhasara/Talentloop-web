import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type StaffOption = { user_id: string; full_name: string; role: string };
type Request = {
  id: string; title: string; department: string; justification: string; positions: number;
  application_deadline: string; status: string; decision_rationale: string | null;
  staff_profiles?: { full_name: string } | null;
};
type Vacancy = {
  id: string; reference: string; title: string; department: string; location: string;
  employment_type: string; application_deadline: string; status: string; description: string;
};
type Application = {
  id: string; stage: string; source: string; applied_at: string;
  candidates: { full_name: string; email: string; phone: string | null };
  vacancies: { title: string; reference: string };
};

const stages = ['APPLIED', 'SCREENING', 'SHORTLISTED', 'INTERVIEW', 'FINAL_REVIEW', 'OFFER', 'HIRED', 'REJECTED', 'WITHDRAWN'];

function Shell({ label, title, text, children }: { label: string; title: string; text: string; children: ReactNode }) {
  return <DashboardLayout><header className="workspace-header"><span className="eyebrow">{label}</span><h1>{title}</h1><p>{text}</p></header>{children}</DashboardLayout>;
}

export function HRHiringRequestsPage() {
  const [items, setItems] = useState<Request[]>([]);
  const [managers, setManagers] = useState<StaffOption[]>([]);
  const [loadingManagers, setLoadingManagers] = useState(true);
  const [error, setError] = useState('');
  const [rationale, setRationale] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ title: '', department: '', manager: '', justification: '', positions: 1, deadline: '' });

  const load = useCallback(async () => {
    setLoadingManagers(true);
    const [requestsResult, managersResult] = await Promise.all([
      supabase.from('hiring_requests').select('*,staff_profiles!hiring_manager_id(full_name)').order('created_at', { ascending: false }),
      supabase.rpc('list_recruitment_assignees', { p_role: 'HIRING_MANAGER' }),
    ]);
    const failure = requestsResult.error ?? managersResult.error;
    setError(failure ? `Unable to load recruitment options: ${failure.message}` : '');
    setItems((requestsResult.data ?? []) as Request[]);
    setManagers((managersResult.data ?? []) as StaffOption[]);
    setLoadingManagers(false);
  }, []);

  /* oxlint-disable react/set-state-in-effect -- synchronize this page with Supabase records. */
  useEffect(() => { void load(); }, [load]);
  /* oxlint-enable react/set-state-in-effect */

  async function save(event: FormEvent) {
    event.preventDefault();
    const { error: saveError } = await supabase.rpc('save_hiring_request', {
      p_id: null, p_title: form.title, p_department: form.department, p_manager: form.manager,
      p_justification: form.justification, p_positions: form.positions, p_deadline: form.deadline,
      p_workflow: null, p_scorecard: null, p_submit: true,
    });
    if (saveError) setError(saveError.message);
    else {
      setForm({ title: '', department: '', manager: '', justification: '', positions: 1, deadline: '' });
      await load();
    }
  }

  async function decide(id: string, status: string) {
    const { error: decisionError } = await supabase.rpc('decide_hiring_request', { p_id: id, p_decision: status, p_rationale: rationale[id] ?? '' });
    if (decisionError) setError(decisionError.message); else await load();
  }

  const managerPlaceholder = loadingManagers ? 'Loading managers…' : managers.length ? 'Select manager' : 'No active hiring managers';
  return <Shell label="Recruitment" title="Hiring requests" text="Create, review and approve documented hiring needs before opening a vacancy.">
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="configuration-grid">
      <form className="admin-card capability-form" onSubmit={save}>
        <h2>New hiring request</h2>
        <label>Role title<input required minLength={3} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></label>
        <label>Department<input required minLength={2} value={form.department} onChange={event => setForm({ ...form, department: event.target.value })} /></label>
        <label>Hiring manager
          <select required disabled={loadingManagers || managers.length === 0} value={form.manager} onChange={event => setForm({ ...form, manager: event.target.value })}>
            <option value="">{managerPlaceholder}</option>
            {managers.map(manager => <option value={manager.user_id} key={manager.user_id}>{manager.full_name}</option>)}
          </select>
        </label>
        {!loadingManagers && managers.length === 0 && !error && <p className="field-help assignment-help">Create or activate a user with the Hiring Manager role in Admin → Staff Accounts.</p>}
        <label>Business justification<textarea required minLength={20} rows={5} value={form.justification} onChange={event => setForm({ ...form, justification: event.target.value })} /></label>
        <div className="form-pair">
          <label>Positions<input type="number" min={1} max={999} value={form.positions} onChange={event => setForm({ ...form, positions: Number(event.target.value) })} /></label>
          <label>Application deadline<input required type="date" min={new Date().toISOString().slice(0, 10)} value={form.deadline} onChange={event => setForm({ ...form, deadline: event.target.value })} /></label>
        </div>
        <button className="primary-button" disabled={loadingManagers || managers.length === 0}>Submit for approval</button>
      </form>
      <section className="capability-list">
        {items.map(item => <article className="admin-card approval-card" key={item.id}>
          <div className="capability-row-head"><div><h2>{item.title}</h2><small>{item.department} · {item.positions} position(s) · Deadline {item.application_deadline}</small></div><span className="count-badge">{item.status}</span></div>
          <p>{item.justification}</p>
          {item.status === 'PENDING_APPROVAL' && <><textarea rows={3} placeholder="Decision rationale (minimum 20 characters)" value={rationale[item.id] ?? ''} onChange={event => setRationale({ ...rationale, [item.id]: event.target.value })} /><div className="button-row"><button disabled={(rationale[item.id] ?? '').trim().length < 20} onClick={() => void decide(item.id, 'APPROVED')}>Approve</button><button disabled={(rationale[item.id] ?? '').trim().length < 20} onClick={() => void decide(item.id, 'REJECTED')}>Reject</button></div></>}
        </article>)}
      </section>
    </div>
  </Shell>;
}

export function HRVacanciesPage() {
  const [items, setItems] = useState<Vacancy[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [recruiters, setRecruiters] = useState<StaffOption[]>([]);
  const [loadingRecruiters, setLoadingRecruiters] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ request: '', title: '', department: '', location: '', type: 'FULL_TIME', description: '', requirements: '', skills: '', deadline: '', recruiter: '', status: 'DRAFT' });

  const load = useCallback(async () => {
    setLoadingRecruiters(true);
    const [vacanciesResult, requestsResult, recruitersResult] = await Promise.all([
      supabase.from('vacancies').select('*').order('created_at', { ascending: false }),
      supabase.from('hiring_requests').select('*').eq('status', 'APPROVED'),
      supabase.rpc('list_recruitment_assignees', { p_role: 'RECRUITER' }),
    ]);
    const failure = vacanciesResult.error ?? requestsResult.error ?? recruitersResult.error;
    setError(failure ? `Unable to load vacancy options: ${failure.message}` : '');
    setItems((vacanciesResult.data ?? []) as Vacancy[]);
    setRequests((requestsResult.data ?? []) as Request[]);
    setRecruiters((recruitersResult.data ?? []) as StaffOption[]);
    setLoadingRecruiters(false);
  }, []);

  /* oxlint-disable react/set-state-in-effect -- synchronize this page with Supabase records. */
  useEffect(() => { void load(); }, [load]);
  /* oxlint-enable react/set-state-in-effect */

  async function save(event: FormEvent) {
    event.preventDefault();
    const { error: saveError } = await supabase.rpc('save_vacancy', {
      p_id: null, p_request: form.request, p_title: form.title, p_department: form.department,
      p_location: form.location, p_type: form.type, p_description: form.description,
      p_requirements: form.requirements.split('\n').map(value => value.trim()).filter(Boolean),
      p_skills: form.skills.split(',').map(value => value.trim()).filter(Boolean),
      p_deadline: form.deadline, p_recruiter: form.recruiter || null, p_status: form.status,
    });
    if (saveError) setError(saveError.message); else await load();
  }

  return <Shell label="Recruitment" title="Vacancies" text="Open vacancies only after an approved hiring request. Assign ownership and keep requirements explicit.">
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="configuration-grid">
      <form className="admin-card capability-form" onSubmit={save}>
        <h2>Create vacancy</h2>
        <label>Approved request
          <select required value={form.request} onChange={event => { const request = requests.find(value => value.id === event.target.value); setForm({ ...form, request: event.target.value, title: request?.title ?? form.title, department: request?.department ?? form.department }); }}>
            <option value="">{requests.length ? 'Select request' : 'No approved requests available'}</option>
            {requests.map(request => <option key={request.id} value={request.id}>{request.title} · {request.department}</option>)}
          </select>
        </label>
        <div className="form-pair"><label>Title<input required value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></label><label>Department<input required value={form.department} onChange={event => setForm({ ...form, department: event.target.value })} /></label></div>
        <div className="form-pair"><label>Location<input required value={form.location} onChange={event => setForm({ ...form, location: event.target.value })} /></label><label>Employment type<select value={form.type} onChange={event => setForm({ ...form, type: event.target.value })}><option>FULL_TIME</option><option>PART_TIME</option><option>CONTRACT</option><option>INTERN</option></select></label></div>
        <label>Description<textarea required minLength={50} rows={6} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label>
        <label>Requirements (one per line)<textarea rows={4} value={form.requirements} onChange={event => setForm({ ...form, requirements: event.target.value })} /></label>
        <label>Skills (comma separated)<input value={form.skills} onChange={event => setForm({ ...form, skills: event.target.value })} /></label>
        <div className="form-pair"><label>Deadline<input required type="date" value={form.deadline} onChange={event => setForm({ ...form, deadline: event.target.value })} /></label><label>Recruiter
          <select disabled={loadingRecruiters} value={form.recruiter} onChange={event => setForm({ ...form, recruiter: event.target.value })}>
            <option value="">{loadingRecruiters ? 'Loading recruiters…' : recruiters.length ? 'Unassigned' : 'No active recruiters — unassigned'}</option>
            {recruiters.map(recruiter => <option key={recruiter.user_id} value={recruiter.user_id}>{recruiter.full_name}</option>)}
          </select>
        </label></div>
        {!loadingRecruiters && recruiters.length === 0 && !error && <p className="field-help assignment-help">You can save a draft without an owner, or create an active Recruiter account in Admin → Staff Accounts.</p>}
        <label>Status<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}><option>DRAFT</option><option>OPEN</option></select></label>
        <button className="primary-button" disabled={requests.length === 0}>Save vacancy</button>
      </form>
      <section className="capability-list">
        {items.map(vacancy => <article className="admin-card capability-row" key={vacancy.id}><div className="capability-row-head"><div><code>{vacancy.reference}</code><h2>{vacancy.title}</h2></div><span className="count-badge">{vacancy.status}</span></div><p>{vacancy.description}</p><small>{vacancy.department} · {vacancy.location} · Deadline {vacancy.application_deadline}</small></article>)}
      </section>
    </div>
  </Shell>;
}

export function HRCandidatesPage() {
  const [items, setItems] = useState<Application[]>([]);
  const [error, setError] = useState('');
  const [rationale, setRationale] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.from('applications').select('id,stage,source,applied_at,candidates(full_name,email,phone),vacancies(title,reference)').order('applied_at', { ascending: false });
    if (loadError) setError(loadError.message); else { setError(''); setItems((data ?? []) as unknown as Application[]); }
  }, []);
  /* oxlint-disable react/set-state-in-effect -- synchronize this page with Supabase records. */
  useEffect(() => { void load(); }, [load]);
  /* oxlint-enable react/set-state-in-effect */
  async function move(id: string, stage: string) {
    const { error: moveError } = await supabase.rpc('move_application', { p_application: id, p_stage: stage, p_rationale: rationale[id] ?? '' });
    if (moveError) setError(moveError.message); else await load();
  }
  return <Shell label="Recruitment" title="Candidates" text="Review each application in its vacancy context and record every stage decision with evidence.">
    {error && <p className="error-banner">{error}</p>}
    <section className="capability-list">{items.length ? items.map(application => <article className="admin-card candidate-card" key={application.id}><div className="capability-row-head"><div><h2>{application.candidates.full_name}</h2><small>{application.candidates.email} · {application.vacancies.title} ({application.vacancies.reference})</small></div><span className="count-badge">{application.stage}</span></div><textarea rows={2} placeholder="Stage-change rationale (minimum 10 characters)" value={rationale[application.id] ?? ''} onChange={event => setRationale({ ...rationale, [application.id]: event.target.value })} /><div className="button-row">{stages.filter(stage => stage !== application.stage).map(stage => <button key={stage} disabled={(rationale[application.id] ?? '').trim().length < 10} onClick={() => void move(application.id, stage)}>{stage.replaceAll('_', ' ')}</button>)}</div></article>) : <div className="admin-card directory-empty"><h2>No applications yet</h2><p>Applications submitted through the public career portal will appear here.</p></div>}</section>
  </Shell>;
}
