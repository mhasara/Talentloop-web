/* oxlint-disable react/set-state-in-effect -- synchronize the review queue from Supabase. */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type Review = {
  report_id: string; interview_id: string; application_id: string; round_number: number;
  job_title: string; candidate_name: string; scheduled_at: string; attendance: string;
  evaluations: { requirement_id: string; rating: string; evidence: string; notes: string; confidence: string; additional_evidence: boolean }[];
  strengths: string; clarifications: string; recommendation: string; rationale: string; follow_up: string;
  report_status: string; submitted_at: string;
  previous_rounds: { round: number; recommendation: string; attendance: string; status: string }[];
};
const actions = ['APPROVE_REPORT', 'RETURN_FOR_CLARIFICATION', 'NEXT_ROUND', 'FINAL_REVIEW', 'REJECT', 'START_OFFER_PREPARATION'];

export function HRInterviewReviewPage() {
  const [rows, setRows] = useState<Review[]>([]); const [selected, setSelected] = useState('');
  const [action, setAction] = useState(actions[0]); const [reason, setReason] = useState(''); const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data, error: loadError } = await supabase.rpc('hr_interview_review_queue');
    if (loadError) { setError(loadError.message); setLoading(false); return; }
    const values = (data ?? []) as Review[]; setRows(values);
    if (!values.some(item => item.report_id === selected)) setSelected(values[0]?.report_id ?? '');
    setLoading(false);
  }, [selected]);
  useEffect(() => { void load(); }, [load]);
  const current = rows.find(item => item.report_id === selected);

  async function review() {
    if (!current) return; setBusy(true); setError(''); setNotice('');
    const { error: saveError } = await supabase.rpc('review_interview_report', {
      p_report: current.report_id, p_action: action, p_reason: reason, p_candidate_feedback: feedback || null,
    });
    if (saveError) setError(saveError.message);
    else { setNotice('HR action recorded and audited.'); setReason(''); setFeedback(''); await load(); }
    setBusy(false);
  }

  return <DashboardLayout><main className="workspace-page">
    <span className="eyebrow">HR · Interview report review</span><h1>Interview reviews</h1>
    <p>Interviewer recommendations are evidence for your review. They do not change the application outcome automatically.</p>
    {error && <p className="error-banner" role="alert">{error}{error.includes('hr_interview_review_queue') && <span> Apply database migration 202610220002_interview_hiring_workflow.sql, then refresh this page.</span>}</p>}
    {notice && <p className="success-banner" role="status">{notice}</p>}
    {loading ? <section className="admin-card" role="status">Loading submitted reports…</section> : error ? null : !rows.length ?
      <section className="admin-card"><h2>Review queue is clear</h2><p>Submitted interview reports will appear here.</p></section> :
      <div className="interview-review-layout"><nav className="admin-card" aria-label="Submitted interview reports">{rows.map(row =>
        <button key={row.report_id} type="button" className="review-queue-item" aria-current={row.report_id === selected ? 'true' : undefined} onClick={() => setSelected(row.report_id)}>
          <strong>{row.candidate_name}</strong><span>{row.job_title} · Round {row.round_number}</span><small>{new Date(row.submitted_at).toLocaleString()}</small>
        </button>)}</nav>
        {current && <article className="admin-card"><h2>{current.candidate_name} · {current.job_title}</h2>
          <p>Round {current.round_number} · {current.attendance} · Submitted {new Date(current.submitted_at).toLocaleString()}</p>
          <h3>Recommendation: {current.recommendation}</h3><p>{current.rationale}</p>
          <h3>Strengths observed</h3><p>{current.strengths}</p>
          {current.clarifications && <><h3>Clarifications</h3><p>{current.clarifications}</p></>}
          {current.follow_up && <><h3>Suggested follow-up</h3><p>{current.follow_up}</p></>}
          {current.evaluations.length > 0 && <><h3>Requirement evidence</h3>{current.evaluations.map((item, index) => <section key={`${item.requirement_id}-${index}`}>
            <strong>{item.rating.replaceAll('_', ' ')}</strong><p>{item.evidence || 'No evidence recorded.'}</p>
            {item.notes && <p>Notes: {item.notes}</p>}{item.confidence && <p>Limitations: {item.confidence}</p>}
            {item.additional_evidence && <p>Additional evidence requested by interviewer.</p>}
          </section>)}</>}
          {current.previous_rounds.length > 0 && <><h3>Previous rounds</h3><ul>{current.previous_rounds.map(item => <li key={item.round}>Round {item.round}: {item.attendance}, {item.recommendation} ({item.status})</li>)}</ul></>}
          <label>HR action<select value={action} onChange={event => setAction(event.target.value)}>{actions.map(item => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></label>
          <label>Internal rationale<textarea minLength={10} maxLength={3000} value={reason} onChange={event => setReason(event.target.value)} /></label>
          {['NEXT_ROUND', 'FINAL_REVIEW', 'REJECT'].includes(action) && <label>Candidate-safe update<textarea maxLength={2000} value={feedback} onChange={event => setFeedback(event.target.value)} /></label>}
          <div className="form-actions"><button className="primary-button" disabled={busy || reason.trim().length < 10} onClick={() => void review()}>{busy ? 'Recording…' : 'Record HR action'}</button>
            <Link className="secondary-button" to={`/hr/applications/${current.application_id}`}>Open application workspace</Link>
            <Link className="secondary-button" to={`/hr/applications/${current.application_id}/offers`}>Offer workflow</Link>
          </div>
        </article>}
      </div>}
  </main></DashboardLayout>;
}
