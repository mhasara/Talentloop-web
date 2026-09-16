import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../components/auth/AuthContext';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';
import './role-workspaces.css';

type Candidate = { full_name: string; email: string };
type Vacancy = { id: string; reference: string; title: string; department: string; status: string; application_deadline: string };
type Application = { id: string; stage: string; applied_at: string; candidates: Candidate; vacancies: Pick<Vacancy, 'id' | 'reference' | 'title'> };
type StaffOption = { user_id: string; full_name: string; role: string };
type Interview = { id: string; application_id: string; interviewer_id: string; scheduled_at: string; duration_minutes: number; meeting_url: string | null; status: string };
type HiringRequest = { id: string; title: string; department: string; status: string; positions: number; application_deadline: string; justification: string };
type ManagerReview = { application_id: string; recommendation: string; rationale: string; updated_at: string };
type InterviewAssignment = Interview & {
  applications: Application;
  interview_scorecards: { id: string; overall_score: number; recommendation: string; submitted_at: string }[];
};

const applicationStages = ['SCREENING', 'SHORTLISTED', 'INTERVIEW', 'FINAL_REVIEW', 'OFFER', 'REJECTED', 'WITHDRAWN'];

function WorkspaceHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="role-page-header"><header className="workspace-header"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></header>{action}</div>;
}

function Metric({ label, value, tone = '' }: { label: string; value: number; tone?: string }) {
  return <article className={`metric-card role-metric ${tone}`}><span>{label}</span><strong>{value}</strong><small>Current workspace total</small></article>;
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="role-empty"><span aria-hidden="true">◇</span><h3>{title}</h3><p>{text}</p></div>;
}

export function RecruiterWorkspacePage() {
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [interviewers, setInterviewers] = useState<StaffOption[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [schedule, setSchedule] = useState({ application: '', interviewer: '', at: '', duration: 45, url: '' });

  const load = useCallback(async () => {
    const [vacancyResult, applicationResult, interviewerResult, interviewResult] = await Promise.all([
      supabase.from('vacancies').select('id,reference,title,department,status,application_deadline').order('created_at', { ascending: false }),
      supabase.from('applications').select('id,stage,applied_at,candidates(full_name,email),vacancies(id,title,reference)').order('applied_at', { ascending: false }),
      supabase.rpc('list_recruitment_assignees', { p_role: 'INTERVIEWER' }),
      supabase.from('interviews').select('id,application_id,interviewer_id,scheduled_at,duration_minutes,meeting_url,status').order('scheduled_at', { ascending: true }),
    ]);
    const failure = vacancyResult.error ?? applicationResult.error ?? interviewerResult.error ?? interviewResult.error;
    setError(failure?.message ?? '');
    setVacancies((vacancyResult.data ?? []) as Vacancy[]);
    setApplications((applicationResult.data ?? []) as unknown as Application[]);
    setInterviewers((interviewerResult.data ?? []) as StaffOption[]);
    setInterviews((interviewResult.data ?? []) as Interview[]);
  }, []);

  /* oxlint-disable react/set-state-in-effect -- synchronize role workspace with Supabase. */
  useEffect(() => { void load(); }, [load]);
  /* oxlint-enable react/set-state-in-effect */

  async function move(application: Application) {
    const stage = targets[application.id];
    const rationale = rationales[application.id]?.trim() ?? '';
    if (!stage || rationale.length < 10) return;
    setBusy(true); setError(''); setMessage('');
    const { error: moveError } = await supabase.rpc('move_application', { p_application: application.id, p_stage: stage, p_rationale: rationale });
    if (moveError) setError(moveError.message); else { setMessage(`${application.candidates.full_name} moved to ${stage.replaceAll('_', ' ').toLowerCase()}.`); await load(); }
    setBusy(false);
  }

  async function scheduleInterview(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    const { error: scheduleError } = await supabase.rpc('schedule_interview', {
      p_application: schedule.application, p_interviewer: schedule.interviewer,
      p_scheduled_at: new Date(schedule.at).toISOString(), p_duration: schedule.duration,
      p_meeting_url: schedule.url.trim() || null,
    });
    if (scheduleError) setError(scheduleError.message); else { setMessage('Interview scheduled and the candidate moved to the interview stage.'); setSchedule({ application: '', interviewer: '', at: '', duration: 45, url: '' }); await load(); }
    setBusy(false);
  }

  const activeApplications = applications.filter(application => !['HIRED', 'REJECTED', 'WITHDRAWN'].includes(application.stage));
  return <DashboardLayout>
    <WorkspaceHeader eyebrow="Recruiter workspace" title="Keep every candidate moving" description="Manage assigned vacancies, progress applications with evidence, and coordinate structured interviews." action={<Link className="secondary-link role-header-link" to="/notifications">View notifications →</Link>} />
    {error && <p className="error-banner" role="alert">{error}</p>}{message && <p className="success-banner" role="status">{message}</p>}
    <section className="metric-grid role-metrics"><Metric label="Assigned vacancies" value={vacancies.length} /><Metric label="Active candidates" value={activeApplications.length} /><Metric label="Interviews scheduled" value={interviews.filter(item => item.status === 'SCHEDULED').length} /></section>
    <div className="role-workspace-grid">
      <section className="admin-card role-panel">
        <div className="section-heading"><div><span className="eyebrow">Pipeline</span><h2>Assigned candidates</h2></div><span className="count-badge">{applications.length}</span></div>
        {applications.length === 0 ? <Empty title="No assigned candidates" text="Applications appear here after HR assigns you as their recruiter." /> : <div className="role-records">{applications.map(application => <article className="role-record" key={application.id}>
          <div className="role-record-heading"><div><h3>{application.candidates.full_name}</h3><p>{application.vacancies.title} · {application.vacancies.reference}</p></div><span className="count-badge">{application.stage.replaceAll('_', ' ')}</span></div>
          <div className="role-inline-form"><select aria-label={`Next stage for ${application.candidates.full_name}`} value={targets[application.id] ?? ''} onChange={event => setTargets({ ...targets, [application.id]: event.target.value })}><option value="">Choose next stage</option>{applicationStages.filter(stage => stage !== application.stage).map(stage => <option key={stage}>{stage}</option>)}</select><input aria-label={`Rationale for ${application.candidates.full_name}`} placeholder="Decision evidence (10+ characters)" value={rationales[application.id] ?? ''} onChange={event => setRationales({ ...rationales, [application.id]: event.target.value })} /><button disabled={busy || !targets[application.id] || (rationales[application.id]?.trim().length ?? 0) < 10} onClick={() => void move(application)}>Update stage</button></div>
        </article>)}</div>}
      </section>
      <aside className="admin-card role-panel role-sticky-panel">
        <span className="eyebrow">Coordination</span><h2>Schedule interview</h2><p className="field-help">Only active interviewer accounts are available. Scheduling moves the candidate to Interview.</p>
        <form className="capability-form" onSubmit={scheduleInterview}>
          <label>Candidate<select required value={schedule.application} onChange={event => setSchedule({ ...schedule, application: event.target.value })}><option value="">Select candidate</option>{activeApplications.map(application => <option value={application.id} key={application.id}>{application.candidates.full_name} · {application.vacancies.title}</option>)}</select></label>
          <label>Interviewer<select required value={schedule.interviewer} onChange={event => setSchedule({ ...schedule, interviewer: event.target.value })}><option value="">{interviewers.length ? 'Select interviewer' : 'No active interviewers'}</option>{interviewers.map(interviewer => <option value={interviewer.user_id} key={interviewer.user_id}>{interviewer.full_name}</option>)}</select></label>
          <label>Date and time<input required type="datetime-local" min={new Date().toISOString().slice(0, 16)} value={schedule.at} onChange={event => setSchedule({ ...schedule, at: event.target.value })} /></label>
          <label>Duration (minutes)<input required type="number" min={15} max={240} value={schedule.duration} onChange={event => setSchedule({ ...schedule, duration: Number(event.target.value) })} /></label>
          <label>Meeting link (optional)<input type="url" placeholder="https://meet.example.com/..." value={schedule.url} onChange={event => setSchedule({ ...schedule, url: event.target.value })} /></label>
          <button className="primary-button" disabled={busy || interviewers.length === 0}>{busy ? 'Scheduling…' : 'Schedule interview'}</button>
        </form>
      </aside>
    </div>
  </DashboardLayout>;
}

export function HiringManagerWorkspacePage() {
  const { profile } = useAuth();
  const [requests, setRequests] = useState<HiringRequest[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [reviews, setReviews] = useState<ManagerReview[]>([]);
  const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: '', department: '', justification: '', positions: 1, deadline: '' });
  const [reviewForm, setReviewForm] = useState<Record<string, { recommendation: string; rationale: string }>>({});

  const load = useCallback(async () => {
    const [requestResult, applicationResult, reviewResult] = await Promise.all([
      supabase.from('hiring_requests').select('id,title,department,status,positions,application_deadline,justification').order('created_at', { ascending: false }),
      supabase.from('applications').select('id,stage,applied_at,candidates(full_name,email),vacancies(id,title,reference)').in('stage', ['SHORTLISTED', 'INTERVIEW', 'FINAL_REVIEW']).order('updated_at', { ascending: false }),
      supabase.from('hiring_manager_reviews').select('application_id,recommendation,rationale,updated_at'),
    ]);
    const failure = requestResult.error ?? applicationResult.error ?? reviewResult.error;
    setError(failure?.message ?? ''); setRequests((requestResult.data ?? []) as HiringRequest[]); setApplications((applicationResult.data ?? []) as unknown as Application[]); setReviews((reviewResult.data ?? []) as ManagerReview[]);
  }, []);
  /* oxlint-disable react/set-state-in-effect -- synchronize role workspace with Supabase. */
  useEffect(() => { void load(); }, [load]);
  /* oxlint-enable react/set-state-in-effect */

  async function createRequest(event: FormEvent) {
    event.preventDefault(); if (!profile) return; setBusy(true); setError(''); setMessage('');
    const { error: requestError } = await supabase.rpc('save_hiring_request', { p_id: null, p_title: form.title, p_department: form.department, p_manager: profile.user_id, p_justification: form.justification, p_positions: form.positions, p_deadline: form.deadline, p_workflow: null, p_scorecard: null, p_submit: true });
    if (requestError) setError(requestError.message); else { setMessage('Hiring request submitted to HR for approval.'); setForm({ title: '', department: '', justification: '', positions: 1, deadline: '' }); await load(); }
    setBusy(false);
  }
  async function review(application: Application) {
    const value = reviewForm[application.id]; if (!value || value.rationale.trim().length < 20) return;
    setBusy(true); setError(''); setMessage('');
    const { error: reviewError } = await supabase.rpc('submit_hiring_manager_review', { p_application: application.id, p_recommendation: value.recommendation, p_rationale: value.rationale });
    if (reviewError) setError(reviewError.message); else { setMessage(`Review saved for ${application.candidates.full_name}.`); await load(); }
    setBusy(false);
  }
  const reviewed = useMemo(() => new Map(reviews.map(review => [review.application_id, review])), [reviews]);
  return <DashboardLayout>
    <WorkspaceHeader eyebrow="Hiring manager workspace" title="Shape your next team" description="Request approved headcount, follow your roles, and provide documented candidate recommendations." />
    {error && <p className="error-banner" role="alert">{error}</p>}{message && <p className="success-banner" role="status">{message}</p>}
    <section className="metric-grid role-metrics"><Metric label="Hiring requests" value={requests.length} /><Metric label="Awaiting HR" value={requests.filter(item => item.status === 'PENDING_APPROVAL').length} /><Metric label="Candidates to review" value={applications.length} /></section>
    <div className="role-workspace-grid">
      <section className="admin-card role-panel"><div className="section-heading"><div><span className="eyebrow">Human review</span><h2>Candidate recommendations</h2></div><span className="count-badge">{applications.length}</span></div>
        {applications.length === 0 ? <Empty title="No candidates awaiting review" text="Shortlisted candidates for your approved roles will appear here." /> : <div className="role-records">{applications.map(application => { const previous = reviewed.get(application.id); const value = reviewForm[application.id] ?? { recommendation: previous?.recommendation ?? 'ADVANCE', rationale: previous?.rationale ?? '' }; return <article className="role-record" key={application.id}><div className="role-record-heading"><div><h3>{application.candidates.full_name}</h3><p>{application.vacancies.title} · {application.stage.replaceAll('_', ' ')}</p></div>{previous && <span className="count-badge">Reviewed</span>}</div><div className="manager-review-form"><select aria-label={`Recommendation for ${application.candidates.full_name}`} value={value.recommendation} onChange={event => setReviewForm({ ...reviewForm, [application.id]: { ...value, recommendation: event.target.value } })}><option>ADVANCE</option><option>HOLD</option><option>DECLINE</option></select><textarea rows={3} placeholder="Document job-related evidence (20+ characters)" value={value.rationale} onChange={event => setReviewForm({ ...reviewForm, [application.id]: { ...value, rationale: event.target.value } })} /><button disabled={busy || value.rationale.trim().length < 20} onClick={() => void review(application)}>Save recommendation</button></div></article>; })}</div>}
      </section>
      <aside className="admin-card role-panel role-sticky-panel"><span className="eyebrow">Workforce request</span><h2>Request a new role</h2><p className="field-help">Submissions go to HR for documented approval before a vacancy can be published.</p><form className="capability-form" onSubmit={createRequest}><label>Role title<input required minLength={3} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></label><label>Department<input required minLength={2} value={form.department} onChange={event => setForm({ ...form, department: event.target.value })} /></label><label>Business justification<textarea required minLength={20} rows={5} value={form.justification} onChange={event => setForm({ ...form, justification: event.target.value })} /></label><div className="form-pair"><label>Positions<input required type="number" min={1} max={999} value={form.positions} onChange={event => setForm({ ...form, positions: Number(event.target.value) })} /></label><label>Deadline<input required type="date" min={new Date().toISOString().slice(0, 10)} value={form.deadline} onChange={event => setForm({ ...form, deadline: event.target.value })} /></label></div><button className="primary-button" disabled={busy}>{busy ? 'Submitting…' : 'Submit to HR'}</button></form></aside>
    </div>
  </DashboardLayout>;
}

export function InterviewerWorkspacePage() {
  const [interviews, setInterviews] = useState<InterviewAssignment[]>([]);
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState({ score: 3, recommendation: 'MIXED', strengths: '', concerns: '', notes: '' });
  const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.from('interviews').select('id,application_id,interviewer_id,scheduled_at,duration_minutes,meeting_url,status,applications(id,stage,applied_at,candidates(full_name,email),vacancies(id,title,reference)),interview_scorecards(id,overall_score,recommendation,submitted_at)').order('scheduled_at', { ascending: true });
    setError(loadError?.message ?? ''); setInterviews((data ?? []) as unknown as InterviewAssignment[]);
  }, []);
  /* oxlint-disable react/set-state-in-effect -- synchronize role workspace with Supabase. */
  useEffect(() => { void load(); }, [load]);
  /* oxlint-enable react/set-state-in-effect */
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    const { error: scoreError } = await supabase.rpc('submit_interview_scorecard', { p_interview: selected, p_score: form.score, p_recommendation: form.recommendation, p_strengths: form.strengths, p_concerns: form.concerns, p_notes: form.notes });
    if (scoreError) setError(scoreError.message); else { setMessage('Scorecard submitted. Your independent evidence is now available to the hiring team.'); setSelected(''); setForm({ score: 3, recommendation: 'MIXED', strengths: '', concerns: '', notes: '' }); await load(); }
    setBusy(false);
  }
  const scheduled = interviews.filter(interview => interview.status === 'SCHEDULED');
  const selectedInterview = interviews.find(interview => interview.id === selected);
  return <DashboardLayout>
    <WorkspaceHeader eyebrow="Interviewer workspace" title="Structured interviews, clearer evidence" description="See only interviews assigned to you and submit an independent scorecard after each conversation." />
    {error && <p className="error-banner" role="alert">{error}</p>}{message && <p className="success-banner" role="status">{message}</p>}
    <section className="metric-grid role-metrics"><Metric label="Upcoming interviews" value={scheduled.length} /><Metric label="Completed scorecards" value={interviews.filter(item => item.status === 'COMPLETED').length} /><Metric label="Total assignments" value={interviews.length} /></section>
    <div className="role-workspace-grid">
      <section className="admin-card role-panel"><div className="section-heading"><div><span className="eyebrow">Assignments</span><h2>My interviews</h2></div><span className="count-badge">{interviews.length}</span></div>{interviews.length === 0 ? <Empty title="No assigned interviews" text="Your recruiter will schedule interviews here when candidates are ready." /> : <div className="role-records">{interviews.map(interview => <article className={`role-record interview-record${selected === interview.id ? ' selected' : ''}`} key={interview.id}><div className="role-record-heading"><div><h3>{interview.applications.candidates.full_name}</h3><p>{interview.applications.vacancies.title} · {new Date(interview.scheduled_at).toLocaleString()}</p></div><span className="count-badge">{interview.status}</span></div><div className="interview-meta"><span>{interview.duration_minutes} minutes</span>{interview.meeting_url && <a href={interview.meeting_url} target="_blank" rel="noreferrer">Open meeting link ↗</a>}</div>{interview.status === 'SCHEDULED' && <button onClick={() => setSelected(interview.id)}>Complete scorecard</button>}{interview.interview_scorecards?.[0] && <p className="submitted-score">Score {interview.interview_scorecards[0].overall_score}/5 · {interview.interview_scorecards[0].recommendation.replaceAll('_', ' ')}</p>}</article>)}</div>}</section>
      <aside className="admin-card role-panel role-sticky-panel"><span className="eyebrow">Independent evidence</span><h2>Interview scorecard</h2>{!selectedInterview ? <Empty title="Select an interview" text="Choose a scheduled interview to record your assessment." /> : <form className="capability-form" onSubmit={submit}><p className="selected-candidate"><strong>{selectedInterview.applications.candidates.full_name}</strong><span>{selectedInterview.applications.vacancies.title}</span></p><div className="form-pair"><label>Overall score<select value={form.score} onChange={event => setForm({ ...form, score: Number(event.target.value) })}>{[1, 2, 3, 4, 5].map(score => <option key={score} value={score}>{score} / 5</option>)}</select></label><label>Recommendation<select value={form.recommendation} onChange={event => setForm({ ...form, recommendation: event.target.value })}><option>STRONG_YES</option><option>YES</option><option>MIXED</option><option>NO</option><option>STRONG_NO</option></select></label></div><label>Demonstrated strengths<textarea required minLength={5} rows={3} value={form.strengths} onChange={event => setForm({ ...form, strengths: event.target.value })} /></label><label>Concerns or gaps<textarea required minLength={5} rows={3} value={form.concerns} onChange={event => setForm({ ...form, concerns: event.target.value })} /></label><label>Evidence notes<textarea required minLength={10} rows={4} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })} /></label><p className="field-help">Score only job-related evidence. Do not include protected personal characteristics.</p><button className="primary-button" disabled={busy}>{busy ? 'Submitting…' : 'Submit final scorecard'}</button></form>}</aside>
    </div>
  </DashboardLayout>;
}
