import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import type { CandidateJourney } from './careersApi';
import { CandidateEvidenceAssistant } from './CandidateEvidenceAssistant';
import { CandidateInterviewBooking } from './CandidateInterviewBooking';

type Requirement = { id: string; vacancy_id: string; requirement_text: string };
type Evaluation = { application_id: string; job_requirement_id: string; status: string; uncertainty_summary: string | null; recommended_action: string; analysis_version: number };
type Request = { application_id: string; requirement_id: string; request_text: string; status: string };
type Assessment = { application_id: string; requirement_id: string; instructions: string; status: string };
type Interpretation = { id: string; application_id: string; candidate_corrections: Record<string, unknown> };
type Revision = { interpretation_id: string; revision_number: number; corrected_data: Record<string, unknown>; created_at: string };
type Evidence = { application_id: string; created_at: string };
type Checkpoint = { id: string; application_id: string; job_requirement_id: string; status: string; uncertainty_summary: string; importance: string; created_at: string; responded_at: string | null };
type DashboardData = { requirements: Requirement[]; evaluations: Evaluation[]; requests: Request[]; assessments: Assessment[]; interpretations: Interpretation[]; revisions: Revision[]; evidence: Evidence[]; checkpoints: Checkpoint[] };
const emptyData: DashboardData = { requirements: [], evaluations: [], requests: [], assessments: [], interpretations: [], revisions: [], evidence: [], checkpoints: [] };
const resolved = new Set(['SUPPORTED', 'VERIFIED']);
const closed = new Set(['HIRED', 'REJECTED', 'WITHDRAWN']);
const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && !!item.trim()).slice(0, 5) : [];
const text = (value: unknown) => typeof value === 'string' ? value.slice(0, 500) : '';
const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());

export function CandidateEvidenceDashboard({ journey }: { journey: CandidateJourney }) {
  const applications = useMemo(() => [...journey.applications].sort((a, b) => Date.parse(b.applied_at) - Date.parse(a.applied_at)), [journey.applications]);
  const ids = useMemo(() => applications.map(item => item.id), [applications]);
  const [selectedApplicationId, setSelectedId] = useState(ids[0] ?? '');
  const selectedId = ids.includes(selectedApplicationId) ? selectedApplicationId : (ids[0] ?? '');
  const [data, setData] = useState<DashboardData>(emptyData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      if (!ids.length) { setLoading(false); return; }
      setLoading(true); setError('');
      const apps = await supabase.from('applications').select('id,vacancy_id').in('id', ids);
      if (!active) return;
      if (apps.error) { setError('Your application details are temporarily unavailable.'); setLoading(false); return; }
      const vacancies = [...new Set((apps.data ?? []).map(item => item.vacancy_id))];
      const [requirements, evaluations, requests, assessments, interpretations, evidence, checkpoints] = await Promise.all([
        vacancies.length ? supabase.from('job_requirements').select('id,vacancy_id,requirement_text').in('vacancy_id', vacancies).eq('is_active', true) : Promise.resolve({ data: [], error: null }),
        supabase.from('requirement_evaluations').select('application_id,job_requirement_id,status,uncertainty_summary,recommended_action,analysis_version').in('application_id', ids).order('analysis_version', { ascending: false }),
        supabase.from('evidence_requests').select('application_id,requirement_id,request_text,status').in('application_id', ids),
        supabase.from('assessments').select('application_id,requirement_id,instructions,status').in('application_id', ids),
        supabase.from('application_cv_interpretations').select('id,application_id,candidate_corrections').in('application_id', ids),
        supabase.from('candidate_evidence').select('application_id,created_at').in('application_id', ids).order('created_at', { ascending: false }).limit(20),
        supabase.from('ai_decision_checkpoints').select('id,application_id,job_requirement_id,status,uncertainty_summary,importance,created_at,responded_at').in('application_id', ids),
      ]);
      if (!active) return;
      if ([requirements, evaluations, requests, assessments, interpretations, evidence, checkpoints].some(result => result.error)) { setError('Your evidence summary is temporarily unavailable.'); setLoading(false); return; }
      const interpretationIds = (interpretations.data ?? []).map(item => item.id);
      const revisions = interpretationIds.length ? await supabase.from('cv_interpretation_revisions').select('interpretation_id,revision_number,corrected_data,created_at').in('interpretation_id', interpretationIds).order('revision_number', { ascending: false }) : { data: [], error: null };
      if (!active) return;
      if (revisions.error) { setError('Your CV corrections are temporarily unavailable.'); setLoading(false); return; }
      setData({ requirements: requirements.data ?? [], evaluations: evaluations.data ?? [], requests: requests.data ?? [], assessments: assessments.data ?? [], interpretations: interpretations.data ?? [], revisions: revisions.data ?? [], evidence: evidence.data ?? [], checkpoints: checkpoints.data ?? [] });
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [ids]);

  const application = applications.find(item => item.id === selectedId);
  const requirementNames = new Map(data.requirements.map(item => [item.id, item.requirement_text]));
  const activeCheckpoints = data.checkpoints.filter(item => item.application_id === selectedId && ['OPEN','VIEWED'].includes(item.status))
    .sort((a,b) => (a.importance === 'CRITICAL' ? -1 : 0) - (b.importance === 'CRITICAL' ? -1 : 0));
  const pendingCheckpoint = data.checkpoints.find(item => item.application_id === selectedId && item.status === 'UNDER_REVIEW');
  const current = new Map<string, Evaluation>();
  for (const item of data.evaluations.filter(item => item.application_id === selectedId)) if (!current.has(item.job_requirement_id)) current.set(item.job_requirement_id, item);
  const unclear = [...current.values()].filter(item => !resolved.has(item.status)).slice(0, 4);
  const interpretation = data.interpretations.find(item => item.application_id === selectedId);
  const revision = data.revisions.find(item => item.interpretation_id === interpretation?.id);
  const understood = revision?.corrected_data ?? interpretation?.candidate_corrections;
  const request = data.requests.find(item => item.application_id === selectedId && item.status === 'OPEN');
  const assessment = data.assessments.find(item => item.application_id === selectedId && item.status === 'ASSIGNED');
  const actionable = unclear.find(item => !['NO_ACTION', 'WAIT_FOR_HR'].includes(item.recommended_action));
  const next = request ? { title: requirementNames.get(request.requirement_id) ?? 'Evidence request', detail: request.request_text, tab: 'Requests', button: 'Respond to request' }
    : assessment ? { title: requirementNames.get(assessment.requirement_id) ?? 'Assessment', detail: assessment.instructions, tab: 'Assessments', button: 'Open assessment' }
    : actionable ? { title: requirementNames.get(actionable.job_requirement_id) ?? 'Clarify evidence', detail: actionable.uncertainty_summary ?? 'More information may help clarify this requirement.', tab: 'Evidence', button: 'Add evidence' } : null;
  const recent = [
    ...journey.timeline.filter(item => item.application_id === selectedId).map(item => ({ key: `${item.occurred_at}:${item.label}`, label: item.label, date: item.occurred_at })),
    ...data.revisions.filter(item => item.interpretation_id === interpretation?.id).map(item => ({ key: `revision:${item.revision_number}`, label: 'CV interpretation corrected', date: item.created_at })),
    ...data.evidence.filter(item => item.application_id === selectedId).map((item, index) => ({ key: `evidence:${item.created_at}:${index}`, label: 'Evidence submitted', date: item.created_at })),
    ...data.checkpoints.filter(item => item.application_id === selectedId).flatMap(item => [
      { key: `checkpoint:${item.id}`, label: `Clarification requested: ${requirementNames.get(item.job_requirement_id) ?? 'Job requirement'}`, date: item.created_at },
      ...(item.responded_at ? [{ key: `checkpoint-response:${item.id}`, label: `Clarification submitted: ${requirementNames.get(item.job_requirement_id) ?? 'Job requirement'}`, date: item.responded_at }] : []),
    ]),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 5);

  return <div className="candidate-evidence-dashboard candidate-flow">
    <CandidateInterviewBooking applicationId={application?.id} />
    <section className="journey-panel candidate-flow-card"><div className="journey-panel-heading"><div><span className="careers-kicker">01 / Application status</span><h2>Your application</h2></div></div>
      {applications.length > 1 && <label className="candidate-flow-picker">Choose an application<select value={selectedId} onChange={event => setSelectedId(event.target.value)}>{applications.map(item => <option key={item.id} value={item.id}>{item.vacancy_title}</option>)}</select></label>}
      {application ? <><div className="candidate-flow-status"><div><h3>{application.vacancy_title}</h3><p>{application.department} · Applied {new Date(application.applied_at).toLocaleDateString()}</p></div><span className="journey-stage">{application.stage_label}</span></div><p className="candidate-flow-copy">{closed.has(application.stage) ? 'This application has reached an outcome. Open it for candidate-visible details.' : application.next_step || 'Your application is in progress. We will show any action you need to take here.'}</p>{activeCheckpoints[0] && <div className="candidate-checkpoint-alert"><span className="careers-kicker">Action required · AI Decision Checkpoint</span><strong>{requirementNames.get(activeCheckpoints[0].job_requirement_id) ?? 'Important job requirement'}</strong><p>{activeCheckpoints[0].uncertainty_summary}</p><Link className="profile-action" to={`/candidate/checkpoints/${activeCheckpoints[0].id}`}>Review and respond →</Link>{activeCheckpoints.length > 1 && <small>{activeCheckpoints.length - 1} additional clarification{activeCheckpoints.length > 2 ? 's' : ''} require your attention.</small>}</div>}<Link className="profile-action" to={`/candidate/applications/${application.id}`}>View application →</Link></> : <div className="candidate-empty-state">No applications yet. <Link to="/careers">Browse open jobs</Link></div>}
    </section>
    <section className="journey-panel candidate-flow-card"><div className="journey-panel-heading"><div><span className="careers-kicker">02 / CV interpretation</span><h2>What the AI understood</h2></div></div>
      {loading ? <p>Loading your CV interpretation…</p> : error ? <p>{error}</p> : understood ? <div className="candidate-flow-facts"><div><strong>Skills</strong><p>{list(understood.skills).join(' · ') || 'Not identified'}</p></div><div><strong>Experience</strong><p>{list(understood.experience).join(' · ') || 'Not identified'}</p></div><div><strong>Projects</strong><p>{list(understood.projects).join(' · ') || 'Not identified'}</p></div><div><strong>Education</strong><p>{text(understood.education) || 'Not identified'}</p></div></div> : <p>No saved CV interpretation is available for this application.</p>}
      {application && <Link className="profile-action" to="/candidate/profile#cv-interpretation">Review interpretation →</Link>}
    </section>
    <section className="journey-panel candidate-flow-card"><div className="journey-panel-heading"><div><span className="careers-kicker">03 / Your review</span><h2>Is anything wrong?</h2></div></div><p className="candidate-flow-copy">If the CV interpretation missed or misread something, save a correction. Your original extraction stays in the history.</p><Link className="profile-action" to="/candidate/profile#cv-interpretation">Correct interpretation →</Link></section>
    <section className="journey-panel candidate-flow-card"><div className="journey-panel-heading"><div><span className="careers-kicker">04 / Open questions</span><h2>What is still unclear?</h2></div></div>
      {loading ? <p>Checking current evidence…</p> : error ? <p>{error}</p> : unclear.length ? <ul className="candidate-flow-unclear">{unclear.map(item => <li key={item.job_requirement_id}><div><strong>{requirementNames.get(item.job_requirement_id) ?? 'Job requirement'}</strong><p>{item.uncertainty_summary || 'The available evidence does not yet clarify this requirement.'}</p></div><span className={`evidence-badge evidence-${item.status.toLowerCase()}`}>{label(item.status)}</span></li>)}</ul> : <p>No unresolved evidence questions are currently recorded for this application.</p>}
    </section>
    <section className="next-evidence-action candidate-flow-action"><div><span className="careers-kicker">05 / Next step</span><h2>What should I do next?</h2><h3>{loading ? 'Checking your next step…' : error ? 'Actions are unavailable' : activeCheckpoints.length ? 'Respond to your checkpoint' : pendingCheckpoint ? 'Your clarification is under review' : next?.title ?? 'You are up to date'}</h3><p>{loading ? 'Loading requests and assessments.' : error ? 'Your actions are temporarily unavailable. Please refresh to try again.' : activeCheckpoints.length ? 'Review the important uncertainty above and choose how to respond.' : pendingCheckpoint ? 'Your response is saved. HR can review it while the evidence analysis is updated.' : next?.detail ?? (application?.next_step || 'No action is required right now.')}</p></div>{application && !loading && !error && !activeCheckpoints.length && !pendingCheckpoint && next && <Link className="profile-action" to={`/candidate/applications/${application.id}?tab=${next.tab}`}>{next.button} →</Link>}</section>
    <section className="journey-panel candidate-flow-card candidate-recent-activity"><div className="journey-panel-heading"><div><span className="careers-kicker">06 / Activity</span><h2>Recent changes</h2></div></div>{recent.length ? <ul>{recent.map(item => <li key={item.key}><span>{item.label}</span><time dateTime={item.date}>{new Date(item.date).toLocaleDateString()}</time></li>)}</ul> : <p>No recent changes recorded for this application.</p>}</section>
    {application && <CandidateEvidenceAssistant key={application.id} applicationId={application.id} />}
  </div>;
}
