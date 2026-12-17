import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';
import './hr-evidence-workspace.css';
import { HRJobEvidenceAssistant } from './HRJobEvidenceAssistant';

type Applicant={id:string;stage:string;candidates:{full_name:string}|null};
type Requirement={id:string;requirement_text:string;importance:string};
type Evaluation={application_id:string;job_requirement_id:string;status:string;analysis_version:number};

export function HRComparisonPage(){
  const {jobId=''}=useParams();const [job,setJob]=useState<{title:string}|null>(null),[applicants,setApplicants]=useState<Applicant[]>([]),[requirements,setRequirements]=useState<Requirement[]>([]),[evaluations,setEvaluations]=useState<Evaluation[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
  useEffect(()=>{let active=true;void (async()=>{
    const [j,a,r]=await Promise.all([
      supabase.from('vacancies').select('title').eq('id',jobId).maybeSingle(),
      supabase.from('applications').select('id,stage,candidates(full_name)').eq('vacancy_id',jobId).order('applied_at',{ascending:true}).limit(50),
      supabase.from('job_requirements').select('id,requirement_text,importance').eq('vacancy_id',jobId).eq('is_active',true).order('requirement_text'),
    ]);if(!active)return;
    const failure=j.error??a.error??r.error;
    if(failure){setError(failure.message);setLoading(false);return;}
    setJob(j.data);setApplicants((a.data??[]) as unknown as Applicant[]);setRequirements((r.data??[]) as Requirement[]);
    if(a.data?.length){const result=await supabase.from('requirement_evaluations').select('application_id,job_requirement_id,status,analysis_version').in('application_id',a.data.map(item=>item.id)).order('analysis_version',{ascending:false});if(active){setEvaluations((result.data??[]) as Evaluation[]);setError(result.error?.message??'');}}
    if(active)setLoading(false);
  })();return()=>{active=false;};},[jobId]);
  const current=useMemo(()=>new Map([...evaluations].reverse().map(item=>[`${item.application_id}:${item.job_requirement_id}`,item.status])),[evaluations]);
  return <DashboardLayout><div className="hr-page-shell"><header className="hr-page-hero"><div><span>HUMAN COMPARISON</span><h1>{job?.title??'Job evidence comparison'}</h1><p>Compare requirement evidence states. This view does not rank candidates or choose a winner.</p></div></header>
    {loading?<p role="status">Loading comparison…</p>:error?<p role="alert" className="hr-page-error">{error}</p>:!job?<p>Job unavailable in your HR scope.</p>:<section className="hr-page-card"><div style={{overflowX:'auto'}}><table className="hr-comparison-table"><thead><tr><th scope="col">Job requirement</th>{applicants.map(person=><th scope="col" key={person.id}><Link to={`/hr/applications/${person.id}`}>{person.candidates?.full_name??'Candidate'}</Link><small>{person.stage.replaceAll('_',' ')}</small></th>)}</tr></thead><tbody>{requirements.map(requirement=><tr key={requirement.id}><th scope="row">{requirement.requirement_text}<small>{requirement.importance}</small></th>{applicants.map(person=>{const state=current.get(`${person.id}:${requirement.id}`)??'UNKNOWN';return <td key={person.id}><span className={`hr-evidence-state hr-evidence-${state.toLowerCase()}`}>{state}</span></td>;})}</tr>)}</tbody></table></div>{!applicants.length&&<p>No applications to compare yet.</p>}</section>}
    {job&&<HRJobEvidenceAssistant jobId={jobId}/>}
  </div></DashboardLayout>;
}
