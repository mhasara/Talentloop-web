import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { CandidateAccessPage } from './CandidateFeatureShared';
import type { CandidateJourney } from './careersApi';

type Checkpoint = { id: string; application_id: string; candidate_id: string; job_requirement_id: string; requirement_evaluation_id: string;
  status: string; candidate_visible_summary: string; uncertainty_summary: string; importance: string; expires_at: string | null; candidate_confirmed: boolean };
type Evidence = { id: string; evidence_text: string | null; created_at: string };
type LibraryItem = { id: string; title: string; description: string };
type Evaluation = { id: string; status: string; reason: string; uncertainty_summary: string | null; analysis_version: number; created_at: string };
type Response = { response_type: string; clarification_text: string | null; created_at: string };

function CheckpointDetail({ checkpointId, journey }: { checkpointId: string; journey: CandidateJourney }) {
  const [checkpoint, setCheckpoint] = useState<Checkpoint | null>(null);
  const [requirement, setRequirement] = useState('');
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [response, setResponse] = useState<Response | null>(null);
  const [choice, setChoice] = useState('CLARIFICATION');
  const [clarification, setClarification] = useState('');
  const [evidenceId, setEvidenceId] = useState('');
  const [libraryId, setLibraryId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [openedAt] = useState(() => Date.now());
  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data: item, error: readError } = await supabase.from('ai_decision_checkpoints')
      .select('id,application_id,candidate_id,job_requirement_id,requirement_evaluation_id,status,candidate_visible_summary,uncertainty_summary,importance,expires_at,candidate_confirmed')
      .eq('id', checkpointId).maybeSingle();
    if (readError || !item || !journey.applications.some(app => app.id === item.application_id)) {
      setError('This checkpoint is not available to your account.'); setLoading(false); return;
    }
    const [requirementResult, evidenceResult, evaluationsResult, responseResult, libraryResult] = await Promise.all([
      supabase.from('job_requirements').select('requirement_text').eq('id', item.job_requirement_id).maybeSingle(),
      supabase.from('candidate_evidence').select('id,evidence_text,created_at').eq('application_id', item.application_id).eq('requirement_id', item.job_requirement_id).order('created_at', { ascending: false }),
      supabase.from('requirement_evaluations').select('id,status,reason,uncertainty_summary,analysis_version,created_at').eq('application_id', item.application_id).eq('job_requirement_id', item.job_requirement_id).order('analysis_version', { ascending: true }),
      supabase.from('checkpoint_responses').select('response_type,clarification_text,created_at').eq('checkpoint_id', item.id).maybeSingle(),
      supabase.from('candidate_evidence_library').select('id,title,description').is('archived_at',null).order('created_at',{ascending:false}).limit(30),
    ]);
    if ([requirementResult,evidenceResult,evaluationsResult,responseResult,libraryResult].some(result => result.error)) {
      setError('Checkpoint details are temporarily unavailable.'); setLoading(false); return;
    }
    setCheckpoint(item); setRequirement(requirementResult.data?.requirement_text ?? 'Job requirement');
    setEvidence(evidenceResult.data ?? []); setLibrary(libraryResult.data ?? []); setEvaluations(evaluationsResult.data ?? []); setResponse(responseResult.data);
    setLoading(false);
    if (item.status === 'OPEN') void supabase.rpc('view_decision_checkpoint', { p_checkpoint: item.id });
  }, [checkpointId, journey.applications]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault(); if (!checkpoint) return;
    setBusy(true); setError(''); setNotice('');
    const { data, error: callError } = await supabase.functions.invoke('respond-to-decision-checkpoint', {
      body: { checkpointId: checkpoint.id, type: choice, clarification: choice === 'CLARIFICATION' ? clarification.trim() : null,
        evidenceId: choice === 'CONFIRM_INTERPRETATION' ? null : evidenceId || null,
        libraryId: choice === 'CONFIRM_INTERPRETATION' ? null : libraryId || null },
    });
    if (callError || data?.error) setError(data?.error ?? 'Your response could not be submitted.');
    else { setNotice(data?.message ?? 'Your response was saved.'); await load(); }
    setBusy(false);
  }
  async function retry() {
    if (!checkpoint) return;
    setBusy(true); setError('');
    const { data, error: callError } = await supabase.functions.invoke('respond-to-decision-checkpoint', { body: { checkpointId: checkpoint.id, retry: true } });
    if (callError || data?.error) setError(data?.error ?? 'Re-analysis is unavailable.');
    else { setNotice(data?.message ?? 'Your response remains saved for HR review.'); await load(); }
    setBusy(false);
  }
  if (loading) return <div className="candidate-empty-state" role="status">Loading checkpoint…</div>;
  if (!checkpoint) return <p className="career-form-error" role="alert">{error}</p>;
  const open = ['OPEN','VIEWED'].includes(checkpoint.status) && (!checkpoint.expires_at || Date.parse(checkpoint.expires_at) > openedAt);
  const original = evaluations.find(item => item.id === checkpoint.requirement_evaluation_id);
  const latest = evaluations.at(-1);
  return <div className="candidate-portal-content candidate-checkpoint-page">
    <section className="journey-panel"><span className="careers-kicker">AI Decision Checkpoint</span><h2>{requirement}</h2><div className="candidate-checkpoint-meta"><span>Importance: <strong>{checkpoint.importance}</strong></span><span>Evidence state: <strong>{latest?.status ?? original?.status ?? 'Unclear'}</strong></span><span>Status: <strong>{checkpoint.status.replaceAll('_',' ')}</strong></span></div><p>Additional information may help HR review this important job requirement. HR makes the decision.</p></section>
    <section className="journey-panel"><h2>What the system understood</h2><p>{original?.reason ?? checkpoint.candidate_visible_summary}</p><p><strong>What is still unclear:</strong> {checkpoint.uncertainty_summary}</p><p><strong>Why this matters:</strong> Your clarification can help HR review more complete information.</p></section>
    {notice && <p className="smart-apply-note" role="status">{notice}</p>}{error && <p className="career-form-error" role="alert">{error}</p>}
    {open ? <section className="journey-panel"><h2>What would you like to do?</h2><form className="candidate-checkpoint-form" onSubmit={event => void submit(event)}><fieldset><legend>Choose one response</legend>{[
      ['CLARIFICATION','Clarify experience'],['EXISTING_EVIDENCE','Add existing evidence'],['CONFIRM_INTERPRETATION','Confirm current interpretation'],
    ].map(([value,title]) => <label key={value}><input type="radio" name="checkpoint-response" value={value} checked={choice === value} onChange={() => setChoice(value)} />{title}</label>)}</fieldset>
      {choice === 'CLARIFICATION' && <label>Your clarification<textarea required minLength={10} maxLength={3000} rows={5} value={clarification} onChange={event => setClarification(event.target.value)} placeholder="Describe the work you personally did and where HR can find supporting evidence." /></label>}
      {['CLARIFICATION','EXISTING_EVIDENCE'].includes(choice) && <label>{choice === 'CLARIFICATION' ? 'Related evidence (optional)' : 'Choose your own evidence'}<select required={choice === 'EXISTING_EVIDENCE'} value={libraryId ? `library:${libraryId}` : evidenceId ? `application:${evidenceId}` : ''} onChange={event => { const [kind,id] = event.target.value.split(':'); setLibraryId(kind === 'library' ? id : ''); setEvidenceId(kind === 'application' ? id : ''); }}><option value="">{choice === 'CLARIFICATION' ? 'No evidence selected' : 'Choose evidence'}</option>{library.map(item => <option key={item.id} value={`library:${item.id}`}>Evidence Passport: {item.title}</option>)}{evidence.map(item => <option key={item.id} value={`application:${item.id}`}>Application: {item.evidence_text?.slice(0,100) || `Evidence from ${new Date(item.created_at).toLocaleDateString()}`}</option>)}</select></label>}
      {choice === 'CONFIRM_INTERPRETATION' && <p>Confirming is okay. You do not need to claim experience you do not have. HR will see that you confirmed the current interpretation.</p>}
      <button className="career-primary" disabled={busy || (choice === 'EXISTING_EVIDENCE' && !evidenceId && !libraryId)}>{busy ? 'Saving…' : 'Submit response'}</button>
    </form><p>Need to add new material? <Link to={`/candidate/applications/${checkpoint.application_id}?tab=Evidence`}>Add evidence using your application workspace</Link>, then return here to select it.</p></section>
      : <section className="journey-panel"><h2>Response status</h2><p>{checkpoint.expires_at && Date.parse(checkpoint.expires_at) <= openedAt ? 'This clarification window has closed.' : response ? `Your ${response.response_type.toLowerCase().replaceAll('_',' ')} was saved. ${checkpoint.status === 'UNDER_REVIEW' ? 'HR can review it while automated re-analysis is pending.' : 'HR can see the outcome.'}` : 'No response is available.'}</p>{checkpoint.status === 'UNDER_REVIEW' && <button type="button" disabled={busy} onClick={() => void retry()}>Retry re-analysis</button>}</section>}
    <section className="journey-panel"><h2>Evidence history</h2>{evaluations.length ? <ol className="candidate-checkpoint-history">{evaluations.map(item => <li key={item.id}><strong>Version {item.analysis_version}: {item.status}</strong><p>{item.reason}</p><small>{new Date(item.created_at).toLocaleDateString()}</small></li>)}</ol> : <p>No structured evaluation history is available.</p>}{response && <p><strong>Your response:</strong> {response.clarification_text || response.response_type.replaceAll('_',' ').toLowerCase()}</p>}</section>
    <Link to="/candidate/dashboard">← Back to dashboard</Link>
  </div>;
}

export function CandidateDecisionCheckpointPage() {
  const { checkpointId = '' } = useParams();
  return <CandidateAccessPage title="AI Decision Checkpoint" description="Review an important uncertainty and add context before HR finishes its review.">{journey => <CheckpointDetail checkpointId={checkpointId} journey={journey} />}</CandidateAccessPage>;
}
