import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type Path = 'BUILD' | 'MOVE' | 'HIRE';
type Skill = { name: string; level: number; importance: 'REQUIRED' | 'PREFERRED' };
type Result = { recommended_path: Path; confidence: number; summary: string; reasons: string[]; risks: string[]; limitations: string[]; questions_for_hr: string[]; human_review_required: true };
const emptySkill = (): Skill => ({ name: '', level: 3, importance: 'REQUIRED' });
const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';

export function HRAICapabilityPage() {
  const [title,setTitle]=useState(''); const [businessNeed,setBusinessNeed]=useState(''); const [urgency,setUrgency]=useState('MEDIUM'); const [targetDate,setTargetDate]=useState('');
  const [skills,setSkills]=useState<Skill[]>([emptySkill()]); const [requestId,setRequestId]=useState<string>(); const [runId,setRunId]=useState<string>(); const [result,setResult]=useState<Result>();
  const [decision,setDecision]=useState<Path>('BUILD'); const [rationale,setRationale]=useState(''); const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const [saved,setSaved]=useState(false);
  const updateSkill=(index:number,values:Partial<Skill>)=>setSkills(current=>current.map((skill,position)=>position===index?{...skill,...values}:skill));

  async function analyze(event:FormEvent){event.preventDefault();setBusy(true);setError('');setResult(undefined);setSaved(false);try{
    const {data:createdId,error:createError}=await supabase.rpc('create_capability_request',{p_title:title.trim(),p_business_need:businessNeed.trim(),p_urgency:urgency,p_target_date:targetDate||null,p_skills:skills.map(skill=>({...skill,name:skill.name.trim()}))});
    if(createError||!createdId)throw new Error(createError?.message??'Capability request could not be created');setRequestId(createdId);
    const {data,error:functionError}=await supabase.functions.invoke('hr-capability-agent',{body:{requestId:createdId}});if(functionError||!data?.result)throw new Error(data?.error??functionError?.message??'AI analysis failed');
    setRunId(data.runId);setResult(data.result);setDecision(data.result.recommended_path);
  }catch(caught){setError(messageOf(caught));}finally{setBusy(false);}}
  async function saveDecision(event:FormEvent){event.preventDefault();setBusy(true);setError('');try{const {error:decisionError}=await supabase.rpc('record_capability_decision',{p_request:requestId,p_run:runId,p_path:decision,p_rationale:rationale.trim()});if(decisionError)throw decisionError;setSaved(true);}catch(caught){setError(messageOf(caught));}finally{setBusy(false);}}

  return <DashboardLayout><header className="workspace-header"><span className="eyebrow">HR decision support</span><h1>Capability AI</h1><p>Describe a business capability need. AI proposes an explainable BUILD, MOVE, or HIRE path; HR must review and record the final decision.</p></header>
    <div className="ai-notice"><strong>Advisory only</strong><span>Do not enter candidate names, employee names, health data, or other sensitive personal information.</span></div>
    <section className="capability-layout"><form className="admin-card capability-form" onSubmit={analyze}><div className="section-heading"><h2>Capability requirement</h2><Link to="/hr">Back to HR</Link></div>
      <label>Title<input required minLength={3} maxLength={160} value={title} onChange={event=>setTitle(event.target.value)} placeholder="Example: Cloud security capability"/></label>
      <label>Business need<textarea required minLength={20} maxLength={5000} rows={6} value={businessNeed} onChange={event=>setBusinessNeed(event.target.value)} placeholder="Explain the outcome, timeframe, constraints and evidence available."/></label>
      <div className="form-pair"><label>Urgency<select value={urgency} onChange={event=>setUrgency(event.target.value)}><option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option></select></label><label>Target date<input type="date" min={new Date().toISOString().slice(0,10)} value={targetDate} onChange={event=>setTargetDate(event.target.value)}/></label></div>
      <fieldset className="skill-fields"><legend>Required skills</legend>{skills.map((skill,index)=><div className="skill-line" key={index}><input aria-label={`Skill ${index+1}`} required minLength={2} maxLength={100} value={skill.name} onChange={event=>updateSkill(index,{name:event.target.value})} placeholder="Skill name"/><select aria-label={`Level ${index+1}`} value={skill.level} onChange={event=>updateSkill(index,{level:Number(event.target.value)})}>{[1,2,3,4,5].map(level=><option key={level} value={level}>Level {level}</option>)}</select><select aria-label={`Importance ${index+1}`} value={skill.importance} onChange={event=>updateSkill(index,{importance:event.target.value as Skill['importance']})}><option>REQUIRED</option><option>PREFERRED</option></select>{skills.length>1&&<button type="button" onClick={()=>setSkills(current=>current.filter((_,position)=>position!==index))}>Remove</button>}</div>)}</fieldset>
      {skills.length<30&&<button type="button" onClick={()=>setSkills(current=>[...current,emptySkill()])}>Add skill</button>}{error&&<p className="error-banner" role="alert">{error}</p>}<button className="primary-button" disabled={busy} type="submit">{busy?'Analyzing…':'Create and analyze'}</button>
    </form><section className="admin-card result-card" aria-live="polite">{!result?<div className="directory-empty"><h2>Recommendation will appear here</h2><p>It will include reasons, risks, limitations and questions for HR.</p></div>:<><span className={`path-badge path-${result.recommended_path.toLowerCase()}`}>{result.recommended_path}</span><h2>{result.confidence}% confidence</h2><p>{result.summary}</p><ResultList title="Reasons" items={result.reasons}/><ResultList title="Risks" items={result.risks}/><ResultList title="Limitations" items={result.limitations}/><ResultList title="Questions for HR" items={result.questions_for_hr}/><form className="decision-form" onSubmit={saveDecision}><h3>Record the human decision</h3><label>Selected path<select value={decision} onChange={event=>setDecision(event.target.value as Path)}><option>BUILD</option><option>MOVE</option><option>HIRE</option></select></label><label>Decision rationale<textarea required minLength={20} maxLength={3000} rows={4} value={rationale} onChange={event=>setRationale(event.target.value)}/></label><button className="primary-button" disabled={busy||saved}>{saved?'Decision recorded':'Record decision'}</button></form></>}</section></section>
  </DashboardLayout>;
}
function ResultList({title,items}:{title:string;items:string[]}){return <div className="result-list"><h3>{title}</h3>{items.length?<ul>{items.map((item,index)=><li key={index}>{item}</li>)}</ul>:<p>None stated.</p>}</div>;}
