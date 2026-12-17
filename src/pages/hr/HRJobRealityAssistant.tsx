import { useState } from 'react';
import { supabase } from '../../lib/supabase';
type Suggestion={area:string;proposed_change:string;reason:string};
export function HRJobRealityAssistant({jobId}:{jobId:string}){
  const [summary,setSummary]=useState(''),[suggestions,setSuggestions]=useState<Suggestion[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function prepare(){setBusy(true);setError('');const {data,error:invokeError}=await supabase.functions.invoke('hr-job-reality-assistant',{body:{jobId}});if(invokeError||data?.error)setError(data?.error??'Job Reality assistant unavailable.');else{setSummary(data.summary??'');setSuggestions(data.suggestions??[]);}setBusy(false);}
  return <section className="hr-page-card"><span className="hr-page-kicker">AI DRAFT · HUMAN APPROVAL</span><h2>Job Reality assistant</h2><p>Get suggestions for clearer, evidence-based requirements and success criteria. Suggestions do not change the job; review and enter approved edits above.</p><button type="button" className="hr-page-primary" disabled={busy} onClick={()=>void prepare()}>{busy?'Preparing…':'Suggest improvements'}</button>{error&&<p role="alert" className="hr-page-error">{error}</p>}{summary&&<p>{summary}</p>}{suggestions.map((item,index)=><article className="hr-history-list" key={`${item.area}-${index}`}><strong>{item.area}</strong><p>{item.proposed_change}</p><small>Why: {item.reason}</small></article>)}</section>;
}
