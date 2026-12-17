import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { loadCandidatePreferences, type Preferences } from './candidatePreferencesApi';

type Details = { technology_stack:string; expected_autonomy:string; collaboration_level:string; support_expectations:string; first_90_days:string; six_month_success:string };
type Item = { id:string; title:string; description:string; expected_work_percentage:number; importance:string };
const fields: {key:keyof Details;label:string}[] = [
  {key:'technology_stack',label:'Technology stack'},
  {key:'expected_autonomy',label:'Expected autonomy'},
  {key:'collaboration_level',label:'Collaboration'},
  {key:'support_expectations',label:'Support and on-call expectations'},
  {key:'first_90_days',label:'First 90 days'},
  {key:'six_month_success',label:'Six-month success criteria'},
];

export function CandidateJobReality({applicationId}:{applicationId:string}) {
  const [details,setDetails]=useState<Details|null>(null);
  const [items,setItems]=useState<Item[]>([]);
  const [description,setDescription]=useState('');
  const [preferences,setPreferences]=useState<Preferences|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    async function load() {
      setLoading(true);setError('');
      const application=await supabase.from('applications').select('vacancy_id').eq('id',applicationId).maybeSingle();
      if (!active) return;
      if (application.error || !application.data) {setError('Job reality is unavailable for this application.');setLoading(false);return;}
      const vacancyId=application.data.vacancy_id;
      const [vacancy,reality,responsibilities,preferenceResult]=await Promise.all([
        supabase.from('vacancies').select('description').eq('id',vacancyId).maybeSingle(),
        supabase.from('job_reality_details').select('technology_stack,expected_autonomy,collaboration_level,support_expectations,first_90_days,six_month_success').eq('vacancy_id',vacancyId).maybeSingle(),
        supabase.from('job_reality_items').select('id,title,description,expected_work_percentage,importance').eq('vacancy_id',vacancyId).eq('is_active',true).order('created_at'),
        loadCandidatePreferences().catch(()=>null),
      ]);
      if (!active) return;
      if (vacancy.error || reality.error || responsibilities.error) setError('Job reality could not be loaded.');
      else {setDescription(vacancy.data?.description??'');setDetails(reality.data as Details|null);setItems((responsibilities.data??[]) as Item[]);setPreferences(preferenceResult);}
      setLoading(false);
    }
    void load();return()=>{active=false;};
  },[applicationId]);
  return <section className="journey-panel"><div className="journey-panel-heading"><div><span className="careers-kicker">Job reality</span><h2>How this role works</h2></div></div>
    {loading?<p role="status">Loading job reality…</p>:error?<p role="alert">{error}</p>:<>
      <p>{description||'No detailed job description is available.'}</p>
      {items.length?<div className="requirement-list">{items.map(item=><article className="requirement-card" key={item.id}><div className="requirement-heading"><h3>{item.title}</h3><span>{item.expected_work_percentage}% of work · {item.importance.toLowerCase()} importance</span></div><p>{item.description}</p></article>)}</div>:<p className="candidate-safe-note">HR has not added structured responsibilities yet.</p>}
      {details&&<dl className="candidate-reality-details">{fields.map(field=>details[field.key]?<div key={field.key}><dt>{field.label}</dt><dd>{details[field.key]}</dd></div>:null)}</dl>}
      {preferences&&(preferences.career_direction||preferences.work_arrangement||preferences.support_preferences)&&<div className="candidate-empty-state"><strong>Your preferences and this role</strong><span>Career direction: {preferences.career_direction||'Not specified'}. Role responsibilities: {items.map(item=>item.title).join(', ')||'Not detailed yet'}.</span><span>Preferred arrangement: {preferences.work_arrangement||'Not specified'}. Compare this with the job description and ask HR if unclear.</span>{preferences.support_preferences&&<span>Support consideration: You prefer {preferences.support_preferences}. This role describes {details?.support_expectations||'no support expectation yet'}.</span>}<small>This comparison is for your own consideration and does not affect the hiring decision.</small></div>}
    </>}
  </section>;
}
