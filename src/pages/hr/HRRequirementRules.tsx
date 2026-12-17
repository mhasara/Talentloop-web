import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';

type Rule={id:string;requirement_text:string;priority:string;category:string;importance:string;evidence_expectations:string;allows_equivalent_evidence:boolean;resolution_strategy:string};
const categories=['TECHNICAL','EXPERIENCE','EDUCATION','CERTIFICATION','LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE','OTHER'];
const strategies=['REQUEST_EVIDENCE','FOCUSED_ASSESSMENT','INTERVIEW','HR_REVIEW'];
const restricted=new Set(['LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE']);
const label=(value:string)=>value.replaceAll('_',' ').toLowerCase().replace(/\b\w/g,letter=>letter.toUpperCase());

export function HRRequirementRules({jobId}:{jobId:string}) {
  const [rules,setRules]=useState<Rule[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  useEffect(()=>{let active=true;void supabase.from('job_requirements').select('id,requirement_text,priority,category,importance,evidence_expectations,allows_equivalent_evidence,resolution_strategy').eq('vacancy_id',jobId).eq('is_active',true).order('requirement_text').then(({data,error:loadError})=>{if(!active)return;if(loadError)setError('Requirement rules could not be loaded. Apply the latest migration first.');else setRules((data??[]) as Rule[]);setLoading(false);});return()=>{active=false;};},[jobId]);
  async function save(event:FormEvent,rule:Rule){
    event.preventDefault();setBusy(rule.id);setError('');setNotice('');
    const {error:saveError}=await supabase.rpc('save_hr_requirement_evidence_rule',{p_requirement:rule.id,p_category:rule.category,p_importance:rule.importance,p_expectations:rule.evidence_expectations,p_equivalent:rule.allows_equivalent_evidence,p_strategy:rule.resolution_strategy});
    if(saveError)setError(saveError.message);else setNotice(`Evidence rule saved for ${rule.requirement_text}.`);
    setBusy('');
  }
  const update=(id:string,changes:Partial<Rule>)=>setRules(current=>current.map(rule=>rule.id===id?{...rule,...changes}:rule));
  return <section className="hr-page-card hr-reality-fields"><header><div><span className="hr-page-kicker">EVIDENCE STANDARD</span><h2>Requirement rules</h2></div></header><p>Describe the evidence HR will accept. Equivalent practical evidence always requires human review.</p>
    {error&&<p className="hr-page-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {loading?<p role="status">Loading requirement rules…</p>:rules.length?rules.map(rule=><form className="hr-page-card" key={rule.id} onSubmit={event=>void save(event,rule)}><h3>{rule.requirement_text}</h3><p>{label(rule.priority)} requirement</p><div className="hr-field-grid"><label>Category<select value={rule.category} onChange={event=>update(rule.id,{category:event.target.value,allows_equivalent_evidence:restricted.has(event.target.value)?false:rule.allows_equivalent_evidence})}>{categories.map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label><label>Importance<select value={rule.importance} onChange={event=>update(rule.id,{importance:event.target.value})}>{['LOW','MEDIUM','HIGH','CRITICAL'].map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label><label>Resolution if unclear<select value={rule.resolution_strategy} onChange={event=>update(rule.id,{resolution_strategy:event.target.value})}>{strategies.map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label></div><label className="hr-field-wide">Expected evidence<textarea maxLength={2000} rows={3} value={rule.evidence_expectations} onChange={event=>update(rule.id,{evidence_expectations:event.target.value})}/></label><label className="hr-publish-toggle"><input type="checkbox" checked={rule.allows_equivalent_evidence} disabled={restricted.has(rule.category)} onChange={event=>update(rule.id,{allows_equivalent_evidence:event.target.checked})}/><span><strong>Allow equivalent practical evidence</strong><small>Unavailable for legal, licensing, work authorization, and compliance requirements.</small></span></label><div className="hr-form-footer"><button className="hr-page-primary" disabled={busy===rule.id}>{busy===rule.id?'Saving…':'Save evidence rule'}</button></div></form>):<p>No active requirements yet. Save the job requirements above first.</p>}
  </section>;
}
