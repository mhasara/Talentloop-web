import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { functionErrorMessage } from '../../lib/function-error';

const services = [
  ['EVIDENCE_EXTRACTION','Extract CV evidence'], ['REQUIREMENT_EVALUATION','Evaluate requirements'],
  ['UNCERTAINTY_ANALYSIS','Analyze uncertainty'], ['EVIDENCE_RESOLUTION_RECOMMENDATION','Recommend next evidence'],
  ['CHALLENGE_REANALYSIS','Re-analyze challenge'], ['ASSESSMENT_GENERATION','Draft assessment'],
  ['ASSESSMENT_EVALUATION','Review submission'], ['INTERVIEW_PLANNING','Plan HR interview'],
] as const;
type Draft = { id:string; service:string; created_at:string; output:{summary:string;findings:{requirement_id:string;status:string;claim:string;evidence:string;uncertainty:string;minimum_action:string;source_ids:string[]}[];tasks:string[];questions:string[];limitations:string[]} };

export function HRAIEvidencePanel({applicationId}:{applicationId:string}) {
  const [runs,setRuns]=useState<Draft[]>([]);
  const [selectedId,setSelectedId]=useState('');
  const [sources,setSources]=useState<{id:string;label:string;kind:string}[]>([]);
  const [service,setService]=useState<string>('REQUIREMENT_EVALUATION');
  const [sourceId,setSourceId]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [requirements,setRequirements]=useState<Record<string,string>>({});
  const load = useCallback(async () => {
    const [{data:history},{data:application},{data:challenges},{data:submissions},{data:documents}]=await Promise.all([
      supabase.from('ai_analysis_runs').select('id,service,created_at,output').eq('application_id',applicationId).eq('status','NEEDS_REVIEW').order('created_at',{ascending:false}).limit(12),
      supabase.from('applications').select('vacancy_id').eq('id',applicationId).single(),
      supabase.from('candidate_challenges').select('id,statement').eq('application_id',applicationId).limit(20),
      supabase.from('assessment_submissions').select('id,assessments!inner(application_id)').eq('assessments.application_id',applicationId).limit(20),
      supabase.from('candidate_documents').select('id,original_name,kind').eq('application_id',applicationId).eq('kind','CV').limit(10),
    ]);
    setRuns((history??[]) as Draft[]);
    setSources([...(documents??[]).map(d=>({id:d.id,label:`CV: ${d.original_name}`,kind:'EVIDENCE_EXTRACTION'})),
      ...(challenges??[]).map(c=>({id:c.id,label:`Challenge: ${c.statement.slice(0,70)}`,kind:'CHALLENGE_REANALYSIS'})),
      ...(submissions??[]).map(s=>({id:s.id,label:`Assessment submission ${s.id.slice(0,8)}`,kind:'ASSESSMENT_EVALUATION'}))]);
    if (application?.vacancy_id) {
      const {data:rows}=await supabase.from('job_requirements').select('id,requirement_text').eq('vacancy_id',application.vacancy_id).eq('is_active',true);
      setRequirements(Object.fromEntries((rows??[]).map(row=>[row.id,row.requirement_text])));
    }
  },[applicationId]);
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer);},[load]);
  async function analyze() {
    setBusy(true);setError('');
    try {
      const requiresSource=['CHALLENGE_REANALYSIS','ASSESSMENT_EVALUATION'].includes(service);
      if (requiresSource && !sourceId) throw new Error('Select a source first.');
      const {data,error:invokeError}=await supabase.functions.invoke('evidence-ai',{body:{applicationId,service,...(sourceId?{sourceId}:{})}});
      if (invokeError) throw new Error(await functionErrorMessage(invokeError, 'Evidence analysis could not be completed.'));
      if (data?.error) throw new Error(data.error);
      await load();
    } catch (cause) {setError(cause instanceof Error?cause.message:'Evidence analysis failed.');}
    finally {setBusy(false);}
  }
  const selected=runs.find(run=>run.id===selectedId)??runs[0];
  return <section className="admin-card hr-evidence-panel">
    <div className="section-heading"><div><span className="eyebrow">AI draft for human review</span><h2>Evidence resolution tools</h2></div></div>
    <p>AI drafts evidence questions and next actions. HR verifies sources and makes every decision.</p>
    <label>Service<select value={service} onChange={event=>{setService(event.target.value);setSourceId('');}}>{services.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    {['EVIDENCE_EXTRACTION','CHALLENGE_REANALYSIS','ASSESSMENT_EVALUATION'].includes(service)&&<label>Source<select value={sourceId} onChange={event=>setSourceId(event.target.value)}><option value="">{service==='EVIDENCE_EXTRACTION'?'Latest CV':'Select source'}</option>{sources.filter(item=>item.kind===service).map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
    <button type="button" className="primary-button" disabled={busy} onClick={()=>void analyze()}>{busy?'Preparing draft...':'Prepare AI draft'}</button>
    {error&&<p role="alert" className="career-form-error">{error}</p>}
    {!!runs.length&&<label>Saved AI drafts<select value={selected?.id??''} onChange={event=>setSelectedId(event.target.value)}>{runs.map(run=><option key={run.id} value={run.id}>{services.find(([key])=>key===run.service)?.[1]??run.service} · {new Date(run.created_at).toLocaleString()}</option>)}</select></label>}
    {selected&&<article><h3>{services.find(([key])=>key===selected.service)?.[1]??selected.service}</h3><small>{new Date(selected.created_at).toLocaleString()} · Needs HR review</small><p>{selected.output?.summary??'This saved draft has no validated summary. Prepare a fresh draft.'}</p>
      {(selected.output?.findings??[]).map((finding,index)=><div key={`${finding.requirement_id}-${index}`} className="hr-ai-finding"><strong>{requirements[finding.requirement_id]??'Job requirement'} <span className={`hr-evidence-state hr-evidence-${(finding.status??'UNKNOWN').toLowerCase()}`}>{finding.status??'UNKNOWN'}</span></strong><dl><div><dt>What AI found</dt><dd>{finding.claim||'No claim described.'}</dd></div><div><dt>Evidence used</dt><dd>{finding.evidence||'No source evidence described.'}</dd></div><div><dt>Still unclear</dt><dd>{finding.uncertainty||'No uncertainty described.'}</dd></div><div><dt>Suggested HR action</dt><dd>{finding.minimum_action||'Review the source evidence.'}</dd></div></dl><small>{finding.source_ids?.length??0} linked source(s). Open the Evidence tab to verify them.</small></div>)}
      {!!selected.output?.tasks?.length&&<><h4>Assessment drafts</h4><ul>{selected.output.tasks.map((item,index)=><li key={index}>{item}</li>)}</ul></>}
      {!!selected.output?.questions?.length&&<><h4>Interview questions</h4><ul>{selected.output.questions.map((item,index)=><li key={index}>{item}</li>)}</ul></>}
      {!!selected.output?.limitations?.length&&<p>Limitations: {selected.output.limitations.join('; ')}</p>}
    </article>}
  </section>;
}
