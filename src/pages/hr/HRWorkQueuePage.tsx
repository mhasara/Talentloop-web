import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';
import './hr-evidence-workspace.css';

export type WorkFilter = 'all' | 'evidence' | 'clarifications' | 'interviews' | 'decisions';
type Application = { id: string; stage: string; applied_at: string; candidates: { full_name: string } | null; vacancies: { title: string; reference: string; status:string } | null };
type Task = { application_id: string; status: string };
type Checkpoint = Task & { id: string };
type WorkItem = { application: Application; kind: WorkFilter; title: string; description: string; tab: string; priority: number; button: string };
const closed = new Set(['HIRED','REJECTED','WITHDRAWN']);
const filters: { id: WorkFilter; label: string }[] = [
  { id:'all',label:'All work' },{ id:'clarifications',label:'Clarifications' },{ id:'evidence',label:'Evidence' },
  { id:'interviews',label:'Interviews' },{ id:'decisions',label:'Decisions' },
];
const label = (value:string) => value.replaceAll('_',' ').toLowerCase().replace(/\b\w/g, letter=>letter.toUpperCase());

export function HRWorkQueuePage({ initialFilter = 'all' }: { initialFilter?: WorkFilter }) {
  const { pathname } = useLocation();
  const [selectedFilter,setFilter] = useState<{ path:string; value:WorkFilter }|null>(null);
  const filter = selectedFilter?.path === pathname ? selectedFilter.value : initialFilter;
  const [applications,setApplications] = useState<Application[]>([]);
  const [evidence,setEvidence] = useState<Task[]>([]);
  const [requests,setRequests] = useState<Task[]>([]);
  const [challenges,setChallenges] = useState<Task[]>([]);
  const [assessments,setAssessments] = useState<Task[]>([]);
  const [checkpoints,setCheckpoints] = useState<Checkpoint[]>([]);
  const [readyIds,setReadyIds] = useState<Set<string>>(new Set());
  const [search,setSearch] = useState('');
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      const [apps,ev,req,ch,assess,cp,summary] = await Promise.all([
        supabase.from('applications').select('id,stage,applied_at,candidates(full_name),vacancies(title,reference,status)').order('applied_at',{ascending:false}).limit(500),
        supabase.from('candidate_evidence').select('application_id,status').eq('status','UNVERIFIED').limit(1000),
        supabase.from('evidence_requests').select('application_id,status').in('status',['SUBMITTED','RESPONDED','UNDER_REVIEW']).limit(1000),
        supabase.from('candidate_challenges').select('application_id,status').eq('status','OPEN').limit(1000),
        supabase.from('assessments').select('application_id,status').eq('status','SUBMITTED').limit(1000),
        supabase.from('ai_decision_checkpoints').select('id,application_id,status').in('status',['OPEN','VIEWED','UNDER_REVIEW']).limit(1000),
        supabase.rpc('hr_evidence_control_summary'),
      ]);
      if (!active) return;
      const failure=apps.error??ev.error??req.error??ch.error??assess.error??cp.error??summary.error;
      if (failure) setError(failure.message);
      else {
        setApplications((apps.data??[]) as unknown as Application[]); setEvidence(ev.data??[]); setRequests(req.data??[]);
        setChallenges(ch.data??[]); setAssessments(assess.data??[]); setCheckpoints(cp.data??[]);
        setReadyIds(new Set((summary.data?.ready_applications??[]).map((item:{application_id:string})=>item.application_id)));
      }
      setLoading(false);
    }
    void load(); return () => { active=false; };
  }, []);
  const items=useMemo(() => applications.flatMap(application => {
    if (closed.has(application.stage) || (application.vacancies?.status==='CLOSED' && application.vacancies.title==='Archived test vacancy')) return [];
    const id=application.id;
    const count=(rows:Task[])=>rows.filter(item=>item.application_id===id).length;
    const work:WorkItem[]=[];
    const answered=checkpoints.some(item=>item.application_id===id&&item.status==='UNDER_REVIEW');
    const waiting=checkpoints.some(item=>item.application_id===id&&['OPEN','VIEWED'].includes(item.status));
    if (answered) work.push({application,kind:'clarifications',title:'Review candidate clarification',description:'A response is ready for HR to inspect before deciding.',tab:'Overview',priority:1,button:'Review checkpoint'});
    if (count(challenges)) work.push({application,kind:'clarifications',title:'Review candidate challenge',description:'The candidate disputed an interpretation. Compare their explanation with the source evidence.',tab:'Challenges',priority:2,button:'Review challenge'});
    if (count(evidence)) work.push({application,kind:'evidence',title:'Verify submitted evidence',description:`${count(evidence)} item${count(evidence)===1?'':'s'} need source review. AI can prepare a draft; HR verifies the claim.`,tab:'Evidence',priority:3,button:'Review evidence'});
    if (count(requests)) work.push({application,kind:'evidence',title:'Review evidence response',description:'Check the candidate response to an evidence request.',tab:'Requests',priority:4,button:'Review response'});
    if (count(assessments)) work.push({application,kind:'interviews',title:'Review assessment submission',description:'Use the rubric and evidence before planning the human interview.',tab:'Assessments',priority:5,button:'Review assessment'});
    if (application.stage==='INTERVIEW') work.push({application,kind:'interviews',title:'Prepare interview evidence',description:'Focus the interview on unresolved job requirements.',tab:'Interview',priority:6,button:'Prepare interview'});
    if (readyIds.has(id) && !waiting) work.push({application,kind:'decisions',title:'Ready for human decision review',description:'Review the evidence and record a reasoned HR decision.',tab:'Decision',priority:7,button:'Review decision'});
    if (waiting && !answered) work.push({application,kind:'clarifications',title:'Waiting for candidate clarification',description:'The candidate has an open AI Decision Checkpoint. No HR follow-up is required yet.',tab:'Overview',priority:9,button:'View checkpoint'});
    if (!work.length) work.push({application,kind:'all',title:'Application in progress',description:'Open the application to inspect its current stage and evidence.',tab:'Overview',priority:10,button:'Open application'});
    return filter==='all' ? [work.sort((a,b)=>a.priority-b.priority)[0]] : work.filter(item=>item.kind===filter).sort((a,b)=>a.priority-b.priority).slice(0,1);
  }).sort((a,b)=>a.priority-b.priority || Date.parse(a.application.applied_at)-Date.parse(b.application.applied_at)),[applications,evidence,requests,challenges,assessments,checkpoints,readyIds,filter]);
  const visible=items.filter(item=>`${item.application.candidates?.full_name??''} ${item.application.vacancies?.title??''} ${item.application.vacancies?.reference??''}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <DashboardLayout><div className="hr-page-shell hr-work-queue">
    <header className="hr-page-hero hr-queue-hero"><div><span>HR / WORK QUEUE</span><h1>What needs your review</h1><p>One next step per application. Open the evidence, use AI drafts where useful, and record the human outcome.</p></div></header>
    <nav className="hr-work-filters" aria-label="Work filters">{filters.map(item=><button key={item.id} type="button" className={filter===item.id?'is-active':''} aria-current={filter===item.id?'page':undefined} onClick={()=>setFilter({path:pathname,value:item.id})}>{item.label}</button>)}</nav>
    {error&&<p className="hr-page-error" role="alert">Work queue unavailable: {error}</p>}
    <section className="hr-queue-toolbar"><div><span className="hr-page-kicker">PRIORITY WORK</span><h2>{loading?'Loading work…':`${visible.length} application${visible.length===1?'':'s'} to review`}</h2></div><label>Search<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Candidate, job, or reference"/></label></section>
    <section className="hr-page-card hr-queue-card">{loading?<p className="hr-page-empty" role="status">Loading applications…</p>:visible.length?<div className="hr-queue-list">{visible.map((item,index)=><article key={item.application.id}><span className="hr-queue-index">{String(index+1).padStart(2,'0')}</span><span className="hr-queue-avatar">{item.application.candidates?.full_name?.charAt(0).toUpperCase()??'?'}</span><div className="hr-queue-main"><strong>{item.title}</strong><small>{item.application.candidates?.full_name??'Candidate'} · {item.application.vacancies?.title??'Job'}</small><p>{item.description}</p></div><div className="hr-queue-meta"><span className={`hr-status-pill stage-${item.application.stage.toLowerCase()}`}>{label(item.application.stage)}</span></div><Link className="hr-row-link" to={`/hr/applications/${item.application.id}?tab=${item.tab}`}>{item.button} →</Link></article>)}</div>:<div className="hr-page-empty"><strong>No matching work right now</strong><span>{search?'Try another search.':'Choose another filter or return when new work arrives.'}</span></div>}</section>
    <p className="hr-work-note">AI findings are drafts about evidence. HR checks sources and makes every employment decision.</p>
  </div></DashboardLayout>;
}
