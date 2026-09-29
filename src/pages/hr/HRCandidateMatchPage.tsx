import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type Choice = { id: string; stage: string; candidates: { full_name: string }; vacancies: { title: string } };
type Match = { summary: string; matched_criteria: { criterion: string; evidence: string }[]; missing_or_unverified: { criterion: string; reason: string }[]; interview_questions: string[]; limitations: string[] };

async function functionMessage(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'context' in error && error.context instanceof Response) {
    try {
      const body = await error.context.json();
      if (typeof body.error === 'string') return body.error;
    } catch { /* Use the status-specific fallback for non-JSON responses. */ }
    if (error.context.status === 404) return 'The candidate comparison service is not deployed. Deploy candidate-match-agent and try again.';
    if (error.context.status >= 500) return 'The candidate comparison service is unavailable. Check its Supabase secrets and try again.';
  }
  return fallback;
}

export function HRCandidateMatchPage() {
  const [choices, setChoices] = useState<Choice[]>([]);
  const [loading, setLoading] = useState(true);
  const [application, setApplication] = useState('');
  const [evidence, setEvidence] = useState('');
  const [draft, setDraft] = useState('');
  const [result, setResult] = useState<Match>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<'suggest' | 'compare' | null>(null);
  const generation = useRef(0);
  const evidenceInput = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    void supabase.from('applications').select('id,stage,candidates(full_name),vacancies(title)')
      .not('stage', 'in', '(HIRED,REJECTED,WITHDRAWN)').order('applied_at', { ascending: false })
      .then(({ data, error: loadError }) => {
        if (!active) return;
        if (loadError) setError('Applications could not be loaded. Refresh the page to try again.');
        else setChoices((data ?? []) as unknown as Choice[]);
        setLoading(false);
      });
    const requestGeneration = generation;
    return () => { active = false; requestGeneration.current++; };
  }, []);

  function selectApplication(id: string) {
    generation.current++;
    setApplication(id); setEvidence(''); setDraft(''); setResult(undefined); setError(''); setNotice('');
  }

  async function suggest() {
    if (!application || busy) return;
    const current = ++generation.current;
    setBusy('suggest'); setError(''); setNotice(''); setDraft('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('suggest-cv-details', { body: { applicationId: application } });
      if (invokeError) throw new Error(await functionMessage(invokeError, 'The CV could not be read. Try again or enter the details manually.'));
      if (data?.error) throw new Error(data.error);
      if (typeof data?.evidence !== 'string' || data.evidence.length < 50 || data.evidence.length > 16000 || data.human_review_required !== true) throw new Error('A reliable suggestion was not returned. Enter the details manually.');
      if (current === generation.current) setDraft(data.evidence);
    } catch (cause) {
      if (current === generation.current) setError(cause instanceof Error ? cause.message : 'Suggestions are unavailable. Enter the details manually.');
    } finally { if (current === generation.current) setBusy(null); }
  }

  async function analyze(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const current = ++generation.current;
    setBusy('compare'); setError(''); setNotice(''); setResult(undefined);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('candidate-match-agent', { body: { applicationId: application, evidence } });
      if (invokeError) throw new Error(await functionMessage(invokeError, 'The comparison could not be completed. Please try again.'));
      if (data?.error) throw new Error(data.error);
      if (!data?.result) throw new Error('The comparison could not be completed. Please try again.');
      if (current === generation.current) setResult(data.result);
    } catch (cause) {
      if (current === generation.current) setError(cause instanceof Error ? cause.message : 'The comparison could not be completed.');
    } finally { if (current === generation.current) setBusy(null); }
  }

  function useDraft() {
    setEvidence(draft); setDraft(''); setResult(undefined);
    setNotice('Suggested details added. Check them against the original CV and edit anything needed before comparing.');
    evidenceInput.current?.focus();
  }

  return <DashboardLayout>
    <header className="workspace-header"><h1>Compare candidate skills</h1><p>Review CV details, then compare them with the job requirements. You make the final decision.</p></header>
    <div className="configuration-grid">
      <form className="admin-card capability-form" onSubmit={analyze}>
        <h2>Choose a candidate</h2>
        <label htmlFor="match-application">Application</label>
        <select id="match-application" required disabled={loading || Boolean(busy)} value={application} onChange={event => selectApplication(event.target.value)}>
          <option value="">{loading ? 'Loading applications...' : choices.length ? 'Select application' : 'No applications available'}</option>
          {choices.map(item => <option key={item.id} value={item.id}>{item.candidates.full_name} - {item.vacancies.title} ({item.stage.toLowerCase().replaceAll('_', ' ')})</option>)}
        </select>
        <div className="cv-evidence-heading">
          <label htmlFor="cv-evidence">Relevant CV details</label>
          <button type="button" className="cv-suggest-button" onClick={() => void suggest()} disabled={!application || Boolean(busy)} aria-describedby="cv-suggest-help">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3Z" /></svg>
            {busy === 'suggest' ? 'Reading CV...' : 'Suggest CV details'}
          </button>
        </div>
        <p id="cv-suggest-help" className="field-help cv-suggest-help">AI reads the uploaded PDF CV and suggests details for you to review. You can also enter them yourself.</p>
        <textarea id="cv-evidence" ref={evidenceInput} required minLength={50} maxLength={20000} rows={10} value={evidence} disabled={busy === 'compare'} aria-describedby="cv-privacy-help"
          onChange={event => { setEvidence(event.target.value); setResult(undefined); setNotice(''); }} placeholder="Add relevant education, experience, skills, and projects, or select a candidate and choose Suggest CV details." />
        {busy === 'suggest' && <p className="field-help" role="status">Reading the attached CV and preparing a draft. Your current text will stay unchanged.</p>}
        {draft && <section className="cv-draft" aria-labelledby="cv-draft-title">
          <div><span className="count-badge">AI suggestion</span><h3 id="cv-draft-title">Review the suggested details</h3></div>
          <p>These excerpts come from the uploaded CV. Check their accuracy and remove any personal information before using them.</p>
          <pre className="cv-draft-text">{draft}</pre>
          {evidence.trim() && <p className="field-help">Using this draft will replace the details currently in the box.</p>}
          <div className="button-row"><button type="button" className="primary-button" onClick={useDraft}>Use these details</button><button type="button" onClick={() => setDraft('')}>Discard</button></div>
        </section>}
        <p id="cv-privacy-help" className="field-help">Keep only job-related information. Remove names, contact details, age, gender, religion, and health information before comparing.</p>
        {notice && <p className="success-banner" role="status">{notice}</p>}
        {error && <p className="error-banner" role="alert">{error}</p>}
        <button className="primary-button" disabled={Boolean(busy) || !application || evidence.trim().length < 50}>{busy === 'compare' ? 'Comparing skills...' : 'Compare skills'}</button>
      </form>
      <section className="admin-card result-card" aria-live="polite">
        {!result ? <div className="directory-empty"><h2>{busy === 'compare' ? 'Comparing skills' : 'Ready to compare'}</h2><p>Choose a candidate, review their CV details, then select Compare skills.</p></div> : <>
          <h2>AI evidence review</h2><p>{result.summary}</p>
          <ResultList title="Matched criteria" rows={result.matched_criteria.map(item => `${item.criterion}: ${item.evidence}`)} />
          <ResultList title="Missing or unverified" rows={result.missing_or_unverified.map(item => `${item.criterion}: ${item.reason}`)} />
          <ResultList title="Interview questions" rows={result.interview_questions} />
          <ResultList title="Limitations" rows={result.limitations} />
          <div className="ai-notice"><strong>Human decision required</strong><span>Review the original CV before changing the application stage.</span></div>
        </>}
      </section>
    </div>
  </DashboardLayout>;
}

function ResultList({ title, rows }: { title: string; rows: string[] }) {
  return <div className="result-list"><h3>{title}</h3>{rows.length ? <ul>{rows.map((row, index) => <li key={index}>{row}</li>)}</ul> : <p>None identified.</p>}</div>;
}
