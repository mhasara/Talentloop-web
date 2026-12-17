import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

export type ReadinessIssue = {
  code: string;
  label: string;
  tab: string;
  count: number;
  level: 'NEEDS_REVIEW' | 'BLOCKED';
};
export type ReadinessCheck = {
  id: string;
  status: 'READY' | 'NEEDS_REVIEW' | 'BLOCKED';
  issues_json: ReadinessIssue[];
  critical_requirements_reviewed: boolean;
  high_requirements_reviewed: boolean;
  open_challenges_count: number;
  open_checkpoint_count: number;
  pending_evidence_count: number;
  pending_assessment_review_count: number;
  unreviewed_contradiction_count: number;
  required_interview_complete: boolean;
  mandatory_eligibility_confirmed: boolean;
  override_allowed: boolean;
  created_at: string;
};

export function HRDecisionReadiness({ applicationId, onResult, onNavigate }: {
  applicationId: string;
  onResult: (result: ReadinessCheck | null) => void;
  onNavigate: (tab: string) => void;
}) {
  const [check, setCheck] = useState<ReadinessCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    setLoading(true); setError(''); setCheck(null); onResult(null);
    const { data, error: checkError } = await supabase.rpc('check_human_decision_readiness', { p_application: applicationId });
    if (checkError) setError(checkError.message);
    else { const result = (Array.isArray(data) ? data[0] : data) as ReadinessCheck | undefined;
      if (!result) setError('No readiness result was returned.');
      else { setCheck(result); onResult(result); }
    }
    setLoading(false);
  }, [applicationId, onResult]);
  useEffect(() => { const timer = window.setTimeout(() => void refresh(), 0); return () => window.clearTimeout(timer); }, [refresh]);

  return <section className="admin-card hr-evidence-panel hr-readiness" aria-labelledby="hr-readiness-title">
    <div className="section-heading"><div><span className="eyebrow">Human process safeguard</span><h2 id="hr-readiness-title">Decision readiness</h2></div>
      <button type="button" className="secondary-button" onClick={() => void refresh()} disabled={loading}>Refresh check</button></div>
    <p>This checks whether the process is ready for an HR decision. It does not recommend OFFER or REJECT.</p>
    {loading && <p role="status">Checking requirements, responses, assessments, and human interview evidence…</p>}
    {error && <p className="error-banner" role="alert">Readiness check unavailable: {error}</p>}
    {check && !loading && <>
      <strong className={`hr-readiness-status state-${check.status.toLowerCase()}`}>{check.status === 'READY' ? 'Ready for human decision' : check.status.replaceAll('_', ' ')}</strong>
      <ul className="hr-readiness-list">
        <li className={check.critical_requirements_reviewed ? 'is-clear' : 'has-issue'}>{check.critical_requirements_reviewed ? '✓' : '•'} Critical requirements reviewed</li>
        <li className={check.high_requirements_reviewed ? 'is-clear' : 'has-issue'}>{check.high_requirements_reviewed ? '✓' : '•'} High importance requirements resolved or acknowledged</li>
        <li className={check.open_challenges_count === 0 ? 'is-clear' : 'has-issue'}>{check.open_challenges_count === 0 ? '✓' : '•'} Candidate challenges reviewed</li>
        <li className={check.open_checkpoint_count === 0 ? 'is-clear' : 'has-issue'}>{check.open_checkpoint_count === 0 ? '✓' : '•'} Decision Checkpoints resolved</li>
        <li className={check.pending_evidence_count === 0 ? 'is-clear' : 'has-issue'}>{check.pending_evidence_count === 0 ? '✓' : '•'} Evidence and requests reviewed</li>
        <li className={check.pending_assessment_review_count === 0 ? 'is-clear' : 'has-issue'}>{check.pending_assessment_review_count === 0 ? '✓' : '•'} Assessments reviewed</li>
        <li className={check.required_interview_complete ? 'is-clear' : 'has-issue'}>{check.required_interview_complete ? '✓' : '•'} Required human interview completed</li>
        <li className={check.unreviewed_contradiction_count === 0 ? 'is-clear' : 'has-issue'}>{check.unreviewed_contradiction_count === 0 ? '✓' : '•'} Contradictory evidence reviewed</li>
        <li className={check.mandatory_eligibility_confirmed ? 'is-clear' : 'has-issue'}>{check.mandatory_eligibility_confirmed ? '✓' : '•'} Mandatory eligibility confirmed</li>
      </ul>
      {check.issues_json.length > 0 && <div className="hr-readiness-issues"><h3>What HR should do next</h3>{check.issues_json.map(issue =>
        <button key={issue.code} type="button" onClick={() => onNavigate(issue.tab)}><span>{issue.label}{issue.count > 1 ? ` (${issue.count})` : ''}</span><strong>Review {issue.tab} →</strong></button>)}</div>}
      {check.status === 'NEEDS_REVIEW' && <p>{check.override_allowed ? 'Organization policy permits an HR override with a recorded reason. Resolve issues where possible first.' : 'Organization policy requires these issues to be resolved before OFFER or REJECT.'}</p>}
      {check.status === 'BLOCKED' && <p>Mandatory eligibility must be confirmed. This condition cannot be overridden.</p>}
      <small>Checked {new Date(check.created_at).toLocaleString()}. The database runs a fresh check when a final decision is submitted.</small>
    </>}
  </section>;
}
