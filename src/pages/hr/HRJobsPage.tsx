import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';
import { HRRequirementRules } from './HRRequirementRules';
import { HRJobRealityAssistant } from './HRJobRealityAssistant';
import './hr-evidence-workspace.css';

type Job = { id:string; reference:string; slug:string; title:string; department:string; location:string; employment_type:string; description:string; requirements:string[]; required_skills:string[]; application_deadline:string; status:string; created_at:string };
const blank = { title:'', department:'', location:'', employment_type:'FULL_TIME', description:'', requirements:'', required_skills:'', application_deadline:'', publish:false };
type RealityDetails = { technology_stack:string; expected_autonomy:string; collaboration_level:string; support_expectations:string; first_90_days:string; six_month_success:string };
type Responsibility = { title:string; description:string; expected_work_percentage:number; importance:'LOW'|'MEDIUM'|'HIGH'|'CRITICAL' };
const blankDetails:RealityDetails = { technology_stack:'', expected_autonomy:'', collaboration_level:'', support_expectations:'', first_90_days:'', six_month_success:'' };
const blankResponsibility = ():Responsibility => ({ title:'', description:'', expected_work_percentage:10, importance:'MEDIUM' });
const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, char => char.toUpperCase());

function HRPageHero({ eyebrow, title, children, action }: { eyebrow:string; title:string; children:string; action?:ReactNode }) {
  return <header className="hr-page-hero"><div><span>{eyebrow}</span><h1>{title}</h1><p>{children}</p></div>{action && <div className="hr-page-hero-action">{action}</div>}</header>;
}

export function HRJobsPage({ realityOnly=false }: { realityOnly?:boolean }) {
  const [jobs,setJobs]=useState<Job[]>([]); const [error,setError]=useState(''); const [loading,setLoading]=useState(true);
  const [showClosed,setShowClosed]=useState(false);
  useEffect(()=>{ void supabase.from('vacancies').select('id,reference,slug,title,department,location,employment_type,description,requirements,required_skills,application_deadline,status,created_at').order('created_at',{ascending:false}).then(({data,error:loadError})=>{ setJobs((data??[]) as Job[]); setError(loadError?.message??''); setLoading(false); }); },[]);
  const open = jobs.filter(job => job.status === 'OPEN').length;
  const visibleJobs=jobs.filter(job=>showClosed||job.status!=='CLOSED');
  return <DashboardLayout><div className="hr-page-shell">
    <HRPageHero eyebrow="HIRING / JOB DESIGN" title={realityOnly ? 'Job reality' : 'Jobs you manage'} action={<Link className="hr-page-primary" to="/hr/jobs/new">Create a job <span>→</span></Link>}>{realityOnly ? 'Make the actual work explicit before asking candidates to demonstrate it.' : 'Create clear roles, publish only evaluable requirements, and keep every decision grounded in the job reality.'}</HRPageHero>
    {error && <p className="hr-page-error" role="alert">{error}</p>}
    <section className="hr-job-summary"><span><small>MANAGED JOBS</small><strong>{loading ? '—' : jobs.length}</strong></span><span><small>PUBLISHED</small><strong>{loading ? '—' : open}</strong></span><span><small>DESIGN PRINCIPLE</small><b>Requirements must be testable with evidence.</b></span></section>
    <section className="hr-page-card hr-jobs-card"><header><div><span className="hr-page-kicker">JOB LIBRARY</span><h2>Working roles</h2></div><label className="hr-job-archive-toggle"><input type="checkbox" checked={showClosed} onChange={event=>setShowClosed(event.target.checked)}/> Show closed jobs</label><span className="hr-page-count">{visibleJobs.length} jobs</span></header>
      {loading ? <p className="hr-page-empty" role="status">Loading your jobs…</p> : visibleJobs.length ? <div className="hr-job-list">{visibleJobs.map(job => <article key={job.id}><div className="hr-job-icon">{job.title.charAt(0).toUpperCase()}</div><div className="hr-job-main"><div><strong>{job.title}</strong><span className={`hr-status-pill is-${job.status.toLowerCase()}`}>{label(job.status)}</span></div><small>{job.department} · {job.location} · {label(job.employment_type)}</small><p>{job.description.slice(0,150)}{job.description.length>150?'…':''}</p><div className="hr-job-tags"><span>{job.requirements?.length ?? 0} requirements</span><span>{job.required_skills?.length ?? 0} skills</span><span>Closes {new Date(`${job.application_deadline}T00:00:00`).toLocaleDateString()}</span></div></div><Link className="hr-row-link" to={`/hr/jobs/${job.id}/reality`}>Open reality <span>→</span></Link></article>)}</div> : <div className="hr-page-empty"><strong>No working jobs right now</strong><span>Create a job or show closed jobs to inspect history.</span><Link to="/hr/jobs/new">Create a job →</Link></div>}
    </section>

  </div></DashboardLayout>;
}

export function HRJobRealityPage() {
  const {jobId}=useParams(); const navigate=useNavigate(); const editing=!!jobId;
  const [job,setJob]=useState<Job|null>(null); const [form,setForm]=useState(blank); const [loading,setLoading]=useState(editing); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  const [details,setDetails]=useState<RealityDetails>(blankDetails);
  const [responsibilities,setResponsibilities]=useState<Responsibility[]>([]);
  const [realityBusy,setRealityBusy]=useState(false);
  const [realityMessage,setRealityMessage]=useState('');
  useEffect(()=>{ if (!jobId) return; void supabase.from('vacancies').select('id,reference,slug,title,department,location,employment_type,description,requirements,required_skills,application_deadline,status,created_at').eq('id',jobId).maybeSingle().then(({data,error:loadError})=>{ if (loadError || !data) setError(loadError?.message??'Job not found in your HR scope.'); else { const value=data as Job; setJob(value); setForm({title:value.title,department:value.department,location:value.location,employment_type:value.employment_type,description:value.description,requirements:(value.requirements??[]).join('\n'),required_skills:(value.required_skills??[]).join('\n'),application_deadline:value.application_deadline,publish:value.status==='OPEN'}); } setLoading(false); }); },[jobId]);
  async function save(event:FormEvent) { event.preventDefault(); setBusy(true); setError(''); const requirements=form.requirements.split('\n').map(item=>item.trim()).filter(Boolean); const skills=form.required_skills.split('\n').map(item=>item.trim()).filter(Boolean); const {data,error:saveError}=editing&&job ? await supabase.rpc('update_hr_job',{p_job:job.id,p_title:form.title.trim(),p_department:form.department.trim(),p_location:form.location.trim(),p_type:form.employment_type,p_reality:form.description.trim(),p_requirements:requirements,p_skills:skills,p_deadline:form.application_deadline,p_publish:form.publish}) : await supabase.rpc('create_hr_job',{p_title:form.title.trim(),p_department:form.department.trim(),p_location:form.location.trim(),p_type:form.employment_type,p_reality:form.description.trim(),p_requirements:requirements,p_skills:skills,p_deadline:form.application_deadline,p_publish:form.publish}); if(saveError) setError(saveError.message); else navigate(`/hr/jobs/${data}/reality`,{replace:true}); setBusy(false); }
  useEffect(()=>{ if (!jobId) return; void Promise.all([
    supabase.from('job_reality_details').select('technology_stack,expected_autonomy,collaboration_level,support_expectations,first_90_days,six_month_success').eq('vacancy_id',jobId).maybeSingle(),
    supabase.from('job_reality_items').select('title,description,expected_work_percentage,importance').eq('vacancy_id',jobId).eq('is_active',true).order('created_at'),
  ]).then(([detailResult,itemResult])=>{
    if (detailResult.error || itemResult.error) { setError(detailResult.error?.message ?? itemResult.error?.message ?? 'Could not load structured job reality.'); return; }
    if (detailResult.data) setDetails(detailResult.data as RealityDetails);
    setResponsibilities((itemResult.data??[]) as Responsibility[]);
  }); },[jobId]);
  async function saveStructuredReality(event:FormEvent) {
    event.preventDefault(); if (!jobId) return;
    setRealityBusy(true); setRealityMessage(''); setError('');
    const total=responsibilities.reduce((sum,item)=>sum+Number(item.expected_work_percentage),0);
    if (total>100) { setError('Responsibility percentages must total 100% or less.'); setRealityBusy(false); return; }
    const {error:saveError}=await supabase.rpc('save_hr_job_reality',{p_vacancy:jobId,p_details:details,p_items:responsibilities});
    if (saveError) setError(saveError.message); else setRealityMessage('Structured job reality saved.');
    setRealityBusy(false);
  }
  const update=(key:keyof typeof blank,value:string|boolean)=>setForm(current=>({...current,[key]:value}));
  return <DashboardLayout><div className="hr-page-shell">
    <HRPageHero eyebrow="HIRING / JOB REALITY" title={editing ? 'Shape the evidence standard' : 'Start with the work'}>{editing ? 'Keep the job reality precise so HR can distinguish candidate claims from evidence.' : 'Describe the real work, then define the minimum requirements that candidates can support with evidence.'}</HRPageHero>
    {error&&<p className="hr-page-error" role="alert">{error}</p>}
    {loading?<p className="hr-page-empty" role="status">Loading job reality…</p>:editing&&!job?<p className="hr-page-empty">This job is not available.</p>:<form className="hr-reality-form" onSubmit={event=>void save(event)}>
      <aside className="hr-reality-guide"><span className="hr-page-kicker">THE TEST</span><h2>Could HR ask for evidence of this?</h2><p>Write requirements that describe observable skills, experience, or outcomes. Avoid vague traits and protected attributes.</p><ol><li>Describe the actual work.</li><li>Name each testable requirement.</li><li>Publish when the standard is clear.</li></ol></aside>
      <section className="hr-page-card hr-reality-fields"><header><div><span className="hr-page-kicker">JOB DEFINITION</span><h2>Role details</h2></div>{editing&&<span className={`hr-status-pill is-${job?.status.toLowerCase()}`}>{job?.status}</span>}</header>
        <div className="hr-field-grid"><label>Job title<input required minLength={3} maxLength={160} value={form.title} onChange={event=>update('title',event.target.value)}/></label><label>Department<input required minLength={2} maxLength={120} value={form.department} onChange={event=>update('department',event.target.value)}/></label><label>Location<input required minLength={2} maxLength={160} value={form.location} onChange={event=>update('location',event.target.value)}/></label><label>Employment type<select value={form.employment_type} onChange={event=>update('employment_type',event.target.value)}>{['FULL_TIME','PART_TIME','CONTRACT','INTERN'].map(item=><option key={item} value={item}>{label(item)}</option>)}</select></label></div>
        <label className="hr-field-wide">Job reality<textarea required minLength={50} maxLength={5000} rows={7} value={form.description} onChange={event=>update('description',event.target.value)} placeholder="Describe actual work, constraints, tools, and outcomes."/></label>
        <div className="hr-field-split"><label>Job requirements <small>One observable requirement per line.</small><textarea maxLength={12000} rows={8} value={form.requirements} onChange={event=>update('requirements',event.target.value)} placeholder="Example: Can explain how they designed and tested an accessible React interface."/></label><label>Required skills <small>Use specific skills that can be evidenced.</small><textarea maxLength={12000} rows={8} value={form.required_skills} onChange={event=>update('required_skills',event.target.value)} placeholder={'React\nTypeScript\nAccessibility'}/></label></div>
        <div className="hr-form-footer"><label className="hr-date-field">Application deadline<input required type="date" value={form.application_deadline} onChange={event=>update('application_deadline',event.target.value)}/></label><label className="hr-publish-toggle"><input type="checkbox" checked={form.publish} onChange={event=>update('publish',event.target.checked)}/><span><strong>Publish this job</strong><small>Make it visible on Careers.</small></span></label><button className="hr-page-primary" disabled={busy}>{busy?'Saving…':'Save job reality'} <span>→</span></button></div>
      </section>
    </form>}
    {job&&<form className="hr-page-card hr-reality-fields" onSubmit={event=>void saveStructuredReality(event)}><header><div><span className="hr-page-kicker">STRUCTURED JOB REALITY</span><h2>Responsibilities and success criteria</h2></div></header>
      <p>Describe the work HR will evaluate for this vacancy.</p>
      <div className="hr-field-grid">{([['technology_stack','Technology stack'],['expected_autonomy','Expected autonomy'],['collaboration_level','Collaboration level'],['support_expectations','Support or on-call expectations'],['first_90_days','First 90-day expectations'],['six_month_success','Six-month success criteria']] as const).map(([key,title])=><label key={key}>{title}<textarea rows={3} maxLength={key==='first_90_days'||key==='six_month_success'?4000:2000} value={details[key]} onChange={event=>setDetails(current=>({...current,[key]:event.target.value}))}/></label>)}</div>
      <h3>Job responsibilities</h3><p>Estimated work percentages may total up to 100%.</p>
      {responsibilities.map((item,index)=><div className="hr-page-card" key={index}><div className="hr-field-grid"><label>Title<input required minLength={3} maxLength={160} value={item.title} onChange={event=>setResponsibilities(current=>current.map((row,i)=>i===index?{...row,title:event.target.value}:row))}/></label><label>Expected work %<input required type="number" min={1} max={100} value={item.expected_work_percentage} onChange={event=>setResponsibilities(current=>current.map((row,i)=>i===index?{...row,expected_work_percentage:Number(event.target.value)}:row))}/></label><label>Importance<select value={item.importance} onChange={event=>setResponsibilities(current=>current.map((row,i)=>i===index?{...row,importance:event.target.value as Responsibility['importance']}:row))}>{['LOW','MEDIUM','HIGH','CRITICAL'].map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label></div><label className="hr-field-wide">Description<textarea required minLength={10} maxLength={2000} rows={3} value={item.description} onChange={event=>setResponsibilities(current=>current.map((row,i)=>i===index?{...row,description:event.target.value}:row))}/></label><button type="button" onClick={()=>setResponsibilities(current=>current.filter((_,i)=>i!==index))}>Remove responsibility</button></div>)}
      <div className="hr-form-footer"><button type="button" disabled={responsibilities.length>=20} onClick={()=>setResponsibilities(current=>[...current,blankResponsibility()])}>Add responsibility</button><button className="hr-page-primary" disabled={realityBusy}>{realityBusy?'Saving…':'Save structured reality'}</button></div>
      {realityMessage&&<p role="status">{realityMessage}</p>}
    </form>}
    {job&&<HRRequirementRules jobId={job.id}/>}
    {job&&<HRJobRealityAssistant jobId={job.id}/>}
    {job&&<p className="hr-page-backlinks"><Link to="/hr/jobs">← Back to jobs</Link><Link to={`/careers/${job.slug}`}>View public job ↗</Link></p>}
  </div></DashboardLayout>;
}
