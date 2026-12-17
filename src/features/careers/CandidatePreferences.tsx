import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { emptyPreferences, loadCandidatePreferences, type Preferences } from './candidatePreferencesApi';

const fields:{key:keyof Preferences;label:string;hint:string;max:number}[]=[
  {key:'career_direction',label:'Career direction',hint:'The kind of work you want to grow into',max:500},
  {key:'preferred_technologies',label:'Preferred technologies',hint:'Tools or technologies you enjoy using',max:500},
  {key:'work_arrangement',label:'Work arrangement',hint:'For example, remote, hybrid, or on site',max:500},
  {key:'preferred_responsibilities',label:'Preferred responsibilities',hint:'The work you would like to spend time on',max:1000},
  {key:'support_preferences',label:'Support expectations',hint:'For example, your preference about on-call work',max:500},
];

export function CandidatePreferences() {
  const [value,setValue]=useState<Preferences>(emptyPreferences);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  useEffect(()=>{let active=true;void loadCandidatePreferences().then(data=>{if(active)setValue(data);}).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Preferences are unavailable.');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
  async function save(event:FormEvent) {
    event.preventDefault();setBusy(true);setError('');setNotice('');
    const {error:saveError}=await supabase.rpc('save_candidate_preferences',{
      p_direction:value.career_direction,p_technologies:value.preferred_technologies,
      p_arrangement:value.work_arrangement,p_responsibilities:value.preferred_responsibilities,
      p_support:value.support_preferences,
    });
    if (saveError) setError(saveError.message); else setNotice('Career preferences saved. They will not be used to reject an application.');
    setBusy(false);
  }
  return <section className="journey-panel evidence-profile-section" id="career-preferences"><div className="journey-panel-heading"><div><span className="careers-kicker">Your direction</span><h2>Career Preferences</h2></div></div>
    <p>These preferences help you compare roles with the work you want. They do not determine hiring decisions.</p>
    {loading?<p role="status">Loading preferences…</p>:<form className="evidence-profile-editor" onSubmit={event=>void save(event)}>{fields.map(field=><label key={field.key}>{field.label}<textarea rows={2} maxLength={field.max} value={value[field.key]} onChange={event=>setValue(current=>({...current,[field.key]:event.target.value}))} placeholder={field.hint}/></label>)}<div className="evidence-profile-editor-actions"><button className="career-primary" disabled={busy}>{busy?'Saving…':'Save preferences'}</button></div></form>}
    {error&&<p className="career-form-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  </section>;
}
