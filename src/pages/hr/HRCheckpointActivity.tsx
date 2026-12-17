import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

type Checkpoint = { id: string; job_requirement_id: string; requirement_evaluation_id: string; status: string; importance: string; created_at: string };
type Response = { checkpoint_id: string; response_type: string; clarification_text: string | null; candidate_evidence_id: string | null; library_id: string | null; created_at: string };
type Evaluation = { id: string; job_requirement_id: string; status: string; reason: string; analysis_version: number };

export function HRCheckpointActivity({ applicationId, vacancyId, onNavigate }: { applicationId: string; vacancyId: string; onNavigate: (tab: 'Evidence' | 'Requests' | 'Interview') => void }) {
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [responses, setResponses] = useState<Response[]>([]);
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [names, setNames] = useState<Record<string,string>>({});
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [closing, setClosing] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      const [checkpointResult, requirementResult, evaluationResult] = await Promise.all([
        supabase.from('ai_decision_checkpoints').select('id,job_requirement_id,requirement_evaluation_id,status,importance,created_at').eq('application_id',applicationId).order('created_at',{ascending:false}),
        supabase.from('job_requirements').select('id,requirement_text').eq('vacancy_id',vacancyId),
        supabase.from('requirement_evaluations').select('id,job_requirement_id,status,reason,analysis_version').eq('application_id',applicationId).order('analysis_version',{ascending:false}),
      ]);
      if (!active) return;
      if (checkpointResult.error || requirementResult.error || evaluationResult.error) { setError('Checkpoint activity is temporarily unavailable.'); return; }
      const rows = checkpointResult.data ?? [];
      const responseResult = rows.length ? await supabase.from('checkpoint_responses').select('checkpoint_id,response_type,clarification_text,candidate_evidence_id,library_id,created_at').in('checkpoint_id',rows.map(item=>item.id)) : { data: [], error: null };
      if (!active) return;
      if (responseResult.error) { setError('Checkpoint responses are temporarily unavailable.'); return; }
      setCheckpoints(rows); setResponses(responseResult.data ?? []); setEvaluations(evaluationResult.data ?? []);
      setNames(Object.fromEntries((requirementResult.data ?? []).map(item=>[item.id,item.requirement_text])));
    }
    void load(); return () => { active = false; };
  }, [applicationId, vacancyId, reload]);
  async function closeCheckpoint(id: string) {
    setClosing(id); setError('');
    const { error: saveError } = await supabase.rpc('close_decision_checkpoint_hr', { p_checkpoint: id, p_reason: reason.trim() });
    if (saveError) setError(saveError.message);
    else { setReason(''); setReload(value=>value+1); }
    setClosing('');
  }
  return <section className="admin-card hr-evidence-panel"><div className="section-heading"><div><span className="eyebrow">Candidate clarification</span><h2>Checkpoint activity</h2></div></div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {!error && !checkpoints.length && <p>No AI Decision Checkpoints have been created for this application.</p>}
    {checkpoints.map(item => { const initial = evaluations.find(row=>row.id===item.requirement_evaluation_id); const current = evaluations.find(row=>row.job_requirement_id===item.job_requirement_id); const response = responses.find(row=>row.checkpoint_id===item.id); return <article className="hr-history-list" key={item.id}><h3>{names[item.job_requirement_id] ?? 'Job requirement'} · {item.importance}</h3><p><strong>Initial:</strong> {initial?.status ?? 'Unknown'} — {initial?.reason ?? 'No structured reason available.'}</p><p><strong>Checkpoint:</strong> {item.status.replaceAll('_',' ')}</p><p><strong>Candidate response:</strong> {response ? response.clarification_text || response.response_type.replaceAll('_',' ').toLowerCase() : 'Awaiting candidate response'}</p>{(response?.candidate_evidence_id || response?.library_id) && <p>Candidate linked evidence. Review it in the Evidence tab.</p>}<p><strong>Latest advisory state:</strong> {current?.status ?? 'Not analysed'} — {current?.reason ?? 'HR review is needed.'}</p><div className="candidate-library-actions"><button type="button" onClick={()=>onNavigate('Evidence')}>Accept or revise evidence</button><button type="button" onClick={()=>onNavigate('Requests')}>Request more clarification</button><button type="button" onClick={()=>onNavigate('Interview')}>Resolve in interview</button></div>{['OPEN','VIEWED','UNDER_REVIEW'].includes(item.status) && <div className="hr-decision-form"><label>HR review reason<textarea minLength={20} maxLength={2000} rows={2} value={closing === item.id ? reason : ''} onChange={event=>{ setClosing(item.id); setReason(event.target.value); }} placeholder="Explain why this checkpoint can close after human review." /></label><button type="button" className="secondary-button" disabled={closing !== item.id || reason.trim().length < 20} onClick={()=>void closeCheckpoint(item.id)}>Close after human review</button></div>}</article>; })}
  </section>;
}

