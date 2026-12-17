import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';

type Requirement={id:string;requirement_text:string;importance:string;resolution_strategy:string;evidence_expectations:string|null};
type Evaluation={id:string;job_requirement_id:string;status:string;reason:string;uncertainty_summary:string|null;recommended_action:string;analysis_version:number;source:string};
type Evidence={id:string;requirement_id:string|null;evidence_text:string|null;status:string};
const unresolved=new Set(['PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY']);
const priority:Record<string,number>={CRITICAL:0,HIGH:1,MEDIUM:2,LOW:3};
const actions:Record<string,string>={ADD_PROJECT:'REQUEST_PROJECT',ADD_GITHUB:'REQUEST_EXISTING_EVIDENCE',UPLOAD_DOCUMENT:'REQUEST_EXISTING_EVIDENCE',WRITE_EXPLANATION:'REQUEST_EXPLANATION',COMPLETE_ASSESSMENT:'SHORT_ASSESSMENT',RESOLVE_IN_INTERVIEW:'RESOLVE_IN_INTERVIEW',REVIEW_WITH_HR:'HUMAN_REVIEW'};
const choices=['REQUEST_EXISTING_EVIDENCE','REQUEST_EXPLANATION','REQUEST_PROJECT','SHORT_ASSESSMENT','RESOLVE_IN_INTERVIEW','HUMAN_REVIEW'];

export function HRRequirementMatrix({applicationId,vacancyId,onlyUnresolved=false}:{applicationId:string;vacancyId:string;onlyUnresolved?:boolean}){
  const [requirements,setRequirements]=useState<Requirement[]>([]),[evaluations,setEvaluations]=useState<Evaluation[]>([]),[evidence,setEvidence]=useState<Evidence[]>([]);
  const [selected,setSelected]=useState(''),[action,setAction]=useState(''),[reason,setReason]=useState(''),[state,setState]=useState('PARTIAL'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const load=useCallback(async()=>{const [r,e,v]=await Promise.all([
    supabase.from('job_requirements').select('id,requirement_text,importance,resolution_strategy,evidence_expectations').eq('vacancy_id',vacancyId).eq('is_active',true),
    supabase.from('requirement_evaluations').select('id,job_requirement_id,status,reason,uncertainty_summary,recommended_action,analysis_version,source').eq('application_id',applicationId).order('analysis_version',{ascending:false}),
    supabase.from('candidate_evidence').select('id,requirement_id,evidence_text,status').eq('application_id',applicationId),
  ]);setError(r.error?.message??e.error?.message??v.error?.message??'');setRequirements((r.data??[]) as Requirement[]);setEvaluations((e.data??[]) as Evaluation[]);setEvidence((v.data??[]) as Evidence[]);},[applicationId,vacancyId]);
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer);},[load]);
  const latest=useMemo(()=>new Map([...evaluations].reverse().map(item=>[item.job_requirement_id,item])),[evaluations]);
  const rows=[...requirements].sort((a,b)=>(priority[a.importance]??4)-(priority[b.importance]??4)).filter(item=>!onlyUnresolved||unresolved.has(latest.get(item.id)?.status??'UNKNOWN'));
  const focus=requirements.find(item=>item.id===selected);const evaluation=selected?latest.get(selected):undefined;
  const recommendation=focus?.resolution_strategy==='FOCUSED_ASSESSMENT'?'SHORT_ASSESSMENT':actions[evaluation?.recommended_action??'']??'HUMAN_REVIEW';
  async function submit(event:FormEvent){event.preventDefault();if(!selected||reason.trim().length<20)return;setBusy(true);setError('');setNotice('');
    let result;
    if(action==='HUMAN_REVIEW') result=await supabase.rpc('resolve_requirement_manually',{p_application:applicationId,p_requirement:selected,p_status:state,p_reason:reason.trim(),p_uncertainty:state==='VERIFIED'||state==='SUPPORTED'?'Resolved by HR after reviewing submitted evidence.':reason.trim()});
    else if(action==='SHORT_ASSESSMENT'){setNotice('Open the Assessments tab to review the focused task, rubric, expected evidence, and duration before assigning it.');setBusy(false);return;}
    else if(action==='RESOLVE_IN_INTERVIEW'){setNotice('Open the Interview tab and record a focused human observation for this requirement.');setBusy(false);return;}
    else result=await supabase.rpc('request_candidate_evidence_v2',{p_application:applicationId,p_requirement:selected,p_text:reason.trim(),p_reason:evaluation?.uncertainty_summary??'This job requirement needs clearer supporting evidence.',p_types:[action==='REQUEST_PROJECT'?'PROJECT':action==='REQUEST_EXPLANATION'?'WRITTEN_EXPLANATION':'DOCUMENT'],p_due:null});
    if(result.error)setError(result.error.message);else{setNotice('HR action saved with an audit record.');setReason('');await load();}setBusy(false);
  }
  return <section className="admin-card hr-evidence-panel"><div className="section-heading"><div><span className="eyebrow">Requirement-level review</span><h2>{onlyUnresolved?'Uncertainty control center':'Evidence by requirement'}</h2></div></div>
    <p>Review the sources, remaining uncertainty, and smallest useful next action. AI suggestions require HR judgment.</p>{error&&<p role="alert" className="error-banner">{error}</p>}{notice&&<p role="status" className="success-banner">{notice}</p>}
    <div className="hr-requirement-list">{rows.length?rows.map(item=>{const current=latest.get(item.id),sources=evidence.filter(source=>source.requirement_id===item.id);return <article key={item.id}><div><strong>{item.requirement_text}</strong><small>{item.importance} importance · {sources.length} evidence item(s)</small></div><span className={`hr-evidence-state hr-evidence-${(current?.status??'UNKNOWN').toLowerCase()}`}>{current?.status??'UNKNOWN'}</span><p><strong>Reason:</strong> {current?.reason??'No recorded evaluation yet.'}</p><p><strong>Evidence:</strong> {sources.map(source=>source.evidence_text?.slice(0,120)??'Private document').join('; ')||'No direct submission recorded.'}</p><p><strong>Still unclear:</strong> {current?.uncertainty_summary??'HR review needed.'}</p><p><strong>Suggested action:</strong> {item.resolution_strategy==='FOCUSED_ASSESSMENT'?'Short assessment':(actions[current?.recommended_action??'']??'Human review').replaceAll('_',' ')}</p><button type="button" className="secondary-button" onClick={()=>{setSelected(item.id);setAction('');setReason('');}}>Plan resolution</button></article>;}):<p>{onlyUnresolved?'No unresolved requirements in this application.':'No published requirements yet.'}</p>}</div>
    {focus&&<form className="hr-decision-form" onSubmit={event=>void submit(event)}><h3>Resolve: {focus.requirement_text}</h3><p>Recommended: {recommendation.replaceAll('_',' ')}. Choose the minimum action that will clarify the evidence.</p><label>HR action<select required value={action} onChange={event=>setAction(event.target.value)}><option value="">Choose action</option>{choices.map(value=><option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select></label>{action==='HUMAN_REVIEW'&&<label>Recorded evidence state<select value={state} onChange={event=>setState(event.target.value)}>{['VERIFIED','SUPPORTED','PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY'].map(value=><option key={value}>{value}</option>)}</select></label>}<label>{action==='SHORT_ASSESSMENT'?'Focused assessment instructions':'Job-related reason or candidate request'}<textarea required minLength={20} maxLength={2000} rows={4} value={reason} onChange={event=>setReason(event.target.value)}/></label><button className="primary-button" disabled={busy||!action||reason.trim().length<20}>{busy?'Saving…':'Record HR action'}</button></form>}
  </section>;
}
