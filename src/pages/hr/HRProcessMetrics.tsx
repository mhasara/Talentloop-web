import { useEffect,useState } from 'react';
import { supabase } from '../../lib/supabase';
type Summary={applications:number;avg_unresolved:number;evidence_resolution_rate:number;avg_requests:number;cv_correction_rate:number;challenge_acceptance_rate:number;assessments_avoided:number;avg_completion_days:number;avg_first_hr_review_days:number;hidden_capabilities_recovered:number;stage_wait_days:{stage:string;avg_days:number}[]};
const metrics:[Exclude<keyof Summary,'stage_wait_days'>,string,string][]=[
  ['avg_unresolved','Unresolved requirements','Average per application'],
  ['evidence_resolution_rate','Evidence resolution rate','Verified or supported states, %'],
  ['avg_requests','Evidence requests','Average per application'],
  ['cv_correction_rate','CV correction rate','Confirmed interpretations corrected, %'],
  ['challenge_acceptance_rate','Challenge acceptance','Accepted or partially accepted, %'],
  ['assessments_avoided','Assessments avoided','Resolved requirements without assessment'],
  ['avg_completion_days','Application completion','Average days for closed applications'],
  ['avg_first_hr_review_days','First HR review','Average days from application'],
  ['hidden_capabilities_recovered','Capabilities recovered','Candidate confirmed']
];
export function HRProcessMetrics(){const [data,setData]=useState<Summary|null>(null),[error,setError]=useState('');useEffect(()=>{void supabase.rpc('hr_evidence_process_analytics').then(({data:result,error:loadError})=>{setData(result as Summary|null);setError(loadError?.message??'');});},[]);return <section className="hr-page-card"><span className="hr-page-kicker">PROCESS QUALITY</span><h2>Evidence resolution signals</h2><p>Scoped to jobs this HR user can review. Empty cohorts display zero; compare periods before drawing conclusions.</p>{error&&<p role="alert" className="hr-page-error">{error}</p>}<div className="hr-analytics-metrics">{metrics.map(([key,title,description])=><article key={key}><span>{title}</span><strong>{data?data[key]:'—'}</strong><small>{description}</small></article>)}</div><h3>Average time waiting by stage</h3>{data?.stage_wait_days?.length?<div className="hr-history-list">{data.stage_wait_days.map(item=><div className="hr-list-row" key={item.stage}><strong>{item.stage.replaceAll('_',' ')}</strong><span>{item.avg_days} days</span></div>)}</div>:<p>No completed stage intervals yet.</p>}</section>;}
