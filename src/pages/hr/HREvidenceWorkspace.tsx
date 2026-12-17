import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';

import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';
import { HRResolutionPanel } from './HRResolutionPanel';
import { HRAIEvidencePanel } from './HRAIEvidencePanel';
import { HRInterviewPanel } from './HRInterviewPanel';
import { HRInterviewPlan } from './HRInterviewPlan';
import { HRInterviewScheduling } from './HRInterviewScheduling';
import { HRRequirementMatrix } from './HRRequirementMatrix';
import { HREvidenceAssistant } from './HREvidenceAssistant';
import { HRCheckpointActivity } from './HRCheckpointActivity';
import { HRDecisionReadiness, type ReadinessCheck } from './HRDecisionReadiness';
import './hr-evidence-workspace.css';

type Application = {
  id: string;
  candidate_id:string;
  stage: string;
  applied_at: string;
  updated_at: string;
  source: string;
  candidates: { full_name: string; email: string; phone: string | null; privacy_status: string };
  vacancies: { id: string; title: string; department: string; location: string; description: string; requirements: unknown; required_skills: unknown };
};
type CandidatePreferences={career_direction:string;preferred_technologies:string;work_arrangement:string;preferred_responsibilities:string;support_preferences:string;automated_voice_contact_consent?:boolean;timezone?:string};
type Evaluation = { requirement: string; status: string; claim: string; evidence: string; uncertainty: string; minimum_action: string };
type Finding = { id: string; created_at: string; output: { summary?: string; requirement_evaluations?: Evaluation[]; matched_criteria?: { criterion: string; evidence: string }[]; missing_or_unverified?: { criterion: string; reason: string }[]; interview_questions?: string[]; limitations?: string[] } };
type History = { id: string; from_stage: string | null; to_stage: string; rationale: string; changed_at: string };
type Interview = { id: string; scheduled_at: string; status: string; duration_minutes: number; meeting_url: string | null };
type Tab = 'Overview' | 'Evidence' | 'Requests' | 'Challenges' | 'Assessments' | 'Interview' | 'Decision' | 'Activity';
const tabs: Tab[] = ['Overview', 'Evidence', 'Requests', 'Challenges', 'Assessments', 'Interview', 'Decision', 'Activity'];
const nextStages: Record<string, string[]> = { APPLIED: ['SCREENING', 'SHORTLISTED', 'REJECTED'], SCREENING: ['SHORTLISTED', 'REJECTED'], SHORTLISTED: ['INTERVIEW', 'FINAL_REVIEW', 'REJECTED'], INTERVIEW: ['FINAL_REVIEW', 'REJECTED'], FINAL_REVIEW: ['OFFER', 'REJECTED'], OFFER: ['HIRED', 'REJECTED'] };
const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, char => char.toUpperCase());

function Panel({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) { return <section className="admin-card hr-evidence-panel"><div className="section-heading"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div></div>{children}</section>; }

export function HREvidenceWorkspace() {
  const { applicationId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const [application, setApplication] = useState<Application | null>(null);
  const [candidatePreferences,setCandidatePreferences]=useState<CandidatePreferences|null>(null);
  const [finding, setFinding] = useState<Finding | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>(() => {const requested=searchParams.get('tab');if(requested==='Requirements')return 'Evidence';return tabs.includes(requested as Tab)?requested as Tab:'Overview';});
  const [decision, setDecision] = useState('');
  const [rationale, setRationale] = useState('');
  const [candidateFeedback,setCandidateFeedback]=useState('');
  const [uncertaintyText,setUncertaintyText]=useState('');
  const [privateNotes,setPrivateNotes]=useState('');
  const [decisionEvidence,setDecisionEvidence]=useState<string[]>([]);
  const [readiness,setReadiness]=useState<ReadinessCheck|null>(null);
  const [readinessVersion,setReadinessVersion]=useState(0);
  const [overrideReason,setOverrideReason]=useState('');
  const [latestEvaluations,setLatestEvaluations]=useState<{id:string;job_requirement_id:string;status:string;reason:string;uncertainty_summary:string|null;analysis_version:number}[]>([]);
  const [requirementRows,setRequirementRows]=useState<{id:string;requirement_text:string;importance:string}[]>([]);
  const [openCounts,setOpenCounts]=useState({requests:0,challenges:0,assessments:0});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const [applicationResult, findingResult, historyResult, interviewResult, evaluationResult, requestResult, challengeResult, assessmentResult] = await Promise.all([
      supabase.from('applications').select('id,candidate_id,stage,applied_at,updated_at,source,candidates(full_name,email,phone,privacy_status),vacancies(id,title,department,location,description,requirements,required_skills)').eq('id', applicationId).maybeSingle(),
      supabase.from('application_ai_findings').select('id,created_at,output').eq('application_id', applicationId).eq('kind', 'MATCH_EVIDENCE').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('application_stage_history').select('id,from_stage,to_stage,rationale,changed_at').eq('application_id', applicationId).order('changed_at', { ascending: false }),
      supabase.from('interviews').select('id,scheduled_at,status,duration_minutes,meeting_url').eq('application_id', applicationId).order('scheduled_at', { ascending: false }),
      supabase.from('requirement_evaluations').select('id,job_requirement_id,status,reason,uncertainty_summary,analysis_version').eq('application_id',applicationId).order('analysis_version',{ascending:false}),
      supabase.from('evidence_requests').select('id',{count:'exact',head:true}).eq('application_id',applicationId).in('status',['OPEN','SUBMITTED','UNDER_REVIEW','RESPONDED']),
      supabase.from('candidate_challenges').select('id',{count:'exact',head:true}).eq('application_id',applicationId).eq('status','OPEN'),
      supabase.from('assessments').select('id',{count:'exact',head:true}).eq('application_id',applicationId).in('status',['ASSIGNED','SUBMITTED']),
    ]);
    const failure = applicationResult.error ?? findingResult.error ?? historyResult.error ?? interviewResult.error ?? evaluationResult.error ?? requestResult.error ?? challengeResult.error ?? assessmentResult.error;
    if (failure) setError(failure.message);
    const applicationData=(applicationResult.data??null) as unknown as Application|null;
    setApplication(applicationData);
    if(applicationData?.candidates){const {data}=await supabase.from('candidate_preferences').select('career_direction,preferred_technologies,work_arrangement,preferred_responsibilities,support_preferences,automated_voice_contact_consent,timezone').eq('candidate_id',applicationData.candidate_id).maybeSingle();setCandidatePreferences(data as CandidatePreferences|null);}else setCandidatePreferences(null);
    setFinding((findingResult.data ?? null) as Finding | null);
    setHistory((historyResult.data ?? []) as History[]);
    setInterviews((interviewResult.data ?? []) as Interview[]);
    setLatestEvaluations([...new Map([...(evaluationResult.data??[])].reverse().map(item=>[item.job_requirement_id,item])).values()]);
    setOpenCounts({requests:requestResult.count??0,challenges:challengeResult.count??0,assessments:assessmentResult.count??0});
    if(applicationResult.data?.vacancies){const vacancy=applicationResult.data.vacancies as unknown as Application['vacancies'];const result=await supabase.from('job_requirements').select('id,requirement_text,importance').eq('vacancy_id',vacancy.id).eq('is_active',true);setRequirementRows(result.data??[]);if(result.error)setError(result.error.message);}
    setLoading(false);
  }, [applicationId]);

  useEffect(() => { const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer); }, [load]);

  async function saveDecision(event: FormEvent) {
    event.preventDefault();
    if (!application || !decision || rationale.trim().length < 10) return;
    setBusy(true); setError(''); setNotice('');
    const mappedDecision=decision==='SHORTLISTED'?'SHORTLIST':decision==='REJECTED'?'REJECT':decision;
    const intermediate=['SCREENING','FINAL_REVIEW','HIRED'].includes(decision);
    const { error: decisionError } = intermediate
      ? await supabase.rpc('advance_hr_application',{p_application:application.id,p_stage:decision,p_reason:rationale.trim()})
      : await supabase.rpc('record_hr_decision_with_readiness', { p_application: application.id, p_decision:mappedDecision, p_reason:rationale.trim(),p_evidence:decisionEvidence,p_uncertainty:uncertaintyText.trim(),p_private_notes:privateNotes.trim()||null,p_override_reason:overrideReason.trim()||null,p_candidate_feedback:decision==='REJECTED'?candidateFeedback.trim()||null:null });
    if (decisionError) setError(decisionError.message);
    else { setNotice(`HR decision recorded: ${label(decision)}.`); setDecision(''); setRationale('');setUncertaintyText('');setPrivateNotes('');setDecisionEvidence([]);setCandidateFeedback('');setOverrideReason('');setReadiness(null);setReadinessVersion(value=>value+1); await load(); }
    setBusy(false);
  }
  async function publishFeedback(event:FormEvent) {
    event.preventDefault();if(!application||candidateFeedback.trim().length<10)return;
    setBusy(true);setError('');setNotice('');
    const {error:publishError}=await supabase.rpc('publish_candidate_growth_feedback',{p_application:application.id,p_feedback:candidateFeedback.trim()});
    if(publishError)setError(publishError.message);else {setNotice('Candidate-visible growth feedback published.');setCandidateFeedback('');}
    setBusy(false);
  }

  if (loading) return <DashboardLayout><div className="career-state" role="status">Loading HR Evidence Workspace...</div></DashboardLayout>;
  if (error || !application) return <DashboardLayout><section className="admin-card hr-evidence-error"><h1>{error ? 'Workspace unavailable' : 'Application not found'}</h1><p>{error || 'The application could not be found in the HR scope.'}</p><Link to="/hr/applications">Back to applications</Link></section></DashboardLayout>;

  const uncertainty = requirementRows.filter(item=>!['VERIFIED','SUPPORTED'].includes(latestEvaluations.find(row=>row.job_requirement_id===item.id)?.status??'UNKNOWN'));
  const finalDecision = decision === 'OFFER' || decision === 'REJECTED';
  const finalDecisionBlocked = finalDecision && (!readiness || readiness.status === 'BLOCKED' ||
    (readiness.status === 'NEEDS_REVIEW' && (!readiness.override_allowed || overrideReason.trim().length < 20)));
  const renderTab = () => {
    if (activeTab === 'Overview') return <>
      <Panel eyebrow="Application picture" title="What is resolved and what remains unclear?">
        <div className="hr-evidence-metrics"><span><small>Application stage</small><strong>{label(application.stage)}</strong></span><span><small>Requirements evaluated</small><strong>{latestEvaluations.length} of {requirementRows.length}</strong></span><span><small>Unresolved requirements</small><strong>{uncertainty.length}</strong></span><span><small>Requests awaiting resolution</small><strong>{openCounts.requests}</strong></span><span><small>Open challenges</small><strong>{openCounts.challenges}</strong></span></div>
        <h3>Candidate profile and preferences</h3><dl className="hr-candidate-profile"><div><dt>Email</dt><dd>{application.candidates.email}</dd></div><div><dt>Phone</dt><dd>{application.candidates.phone||'Not provided'}</dd></div><div><dt>Career direction</dt><dd>{candidatePreferences?.career_direction||'Not provided'}</dd></div><div><dt>Preferred technologies</dt><dd>{candidatePreferences?.preferred_technologies||'Not provided'}</dd></div><div><dt>Work arrangement</dt><dd>{candidatePreferences?.work_arrangement||'Not provided'}</dd></div><div><dt>Preferred responsibilities</dt><dd>{candidatePreferences?.preferred_responsibilities||'Not provided'}</dd></div><div><dt>Candidate support preferences</dt><dd>{candidatePreferences?.support_preferences||'Not provided'}</dd></div><div><dt>Automated calling consent</dt><dd>{candidatePreferences?.automated_voice_contact_consent?'Provided':'Not provided'}</dd></div><div><dt>Candidate timezone</dt><dd>{candidatePreferences?.timezone||'Not provided'}</dd></div></dl>
        <h3>Resolved with recorded evidence</h3>
        <div className="hr-history-list">{requirementRows.filter(item=>['VERIFIED','SUPPORTED'].includes(latestEvaluations.find(row=>row.job_requirement_id===item.id)?.status??'')).map(item=>{const evaluation=latestEvaluations.find(row=>row.job_requirement_id===item.id);return <article key={item.id}><strong>{item.requirement_text} · {evaluation?.status}</strong><p>{evaluation?.reason}</p></article>;})}</div>
        <h3>Still unclear and why</h3>
        <div className="hr-history-list">{uncertainty.length?uncertainty.map(item=>{const evaluation=latestEvaluations.find(row=>row.job_requirement_id===item.id);return <article key={item.id}><strong>{item.requirement_text} · {item.importance} · {evaluation?.status??'UNKNOWN'}</strong><p>{evaluation?.uncertainty_summary??evaluation?.reason??'No evaluation has been recorded yet.'}</p></article>;}):<p>No unresolved requirement is recorded.</p>}</div>
      </Panel>
      <Panel eyebrow="HR attention" title="What needs your attention now?"><p>{openCounts.challenges} open challenge(s), {openCounts.requests} request(s), and {openCounts.assessments} assessment(s) need resolution or review. Use the relevant tab to inspect sources before making a decision.</p></Panel>
    </>;    if (activeTab === 'Evidence') return <HRRequirementMatrix applicationId={application.id} vacancyId={application.vacancies.id}/>;
    if (activeTab === 'Requests') return <HRResolutionPanel applicationId={application.id} vacancyId={application.vacancies.id} kind="Requests" />;
    if (activeTab === 'Challenges') return <HRResolutionPanel applicationId={application.id} vacancyId={application.vacancies.id} kind="Challenges" />;
    if (activeTab === 'Assessments') return <HRResolutionPanel applicationId={application.id} vacancyId={application.vacancies.id} kind="Assessments" />;
    if (activeTab === 'Interview') return <><Panel eyebrow="Interview planning" title="Human interview evidence areas"><p>AI may prepare remaining uncertainty areas, suggested questions, follow-up questions, and an evidence rubric. It must not conduct the interview.</p>{finding?.output.interview_questions?.length ? <ul>{finding.output.interview_questions.map(question => <li key={question}>{question}</li>)}</ul> : <div className="directory-empty">No interview preparation prompts are available yet.</div>}{interviews.map(interview => <div className="hr-list-row" key={interview.id}><strong>{label(interview.status)}</strong><span>{new Date(interview.scheduled_at).toLocaleString()} · {interview.duration_minutes} minutes</span></div>)}</Panel></>;
    if (activeTab === 'Decision') return <><HRDecisionReadiness key={`${application.id}:${readinessVersion}`} applicationId={application.id} onResult={setReadiness} onNavigate={tab=>setActiveTab(tabs.includes(tab as Tab)?tab as Tab:'Overview')}/><Panel eyebrow="Human decision" title="Record an HR decision"><p>HR reviews the evidence and records the decision. Private notes and candidate-visible feedback are separate.</p>{notice && <p className="success-banner" role="status">{notice}</p>}<form className="hr-decision-form" onSubmit={event => void saveDecision(event)}><label>Decision or stage<select required value={decision} onChange={event => setDecision(event.target.value)}><option value="">Select action</option>{(nextStages[application.stage] ?? []).map(stage => <option value={stage} key={stage}>{label(stage)}</option>)}</select></label><label>Reason and supporting evidence<textarea required minLength={20} maxLength={2000} rows={4} value={rationale} onChange={event => setRationale(event.target.value)} placeholder="Describe the job-related evidence supporting this decision." /></label>{!['SCREENING','FINAL_REVIEW','HIRED'].includes(decision)&&<><fieldset><legend>Evaluations considered</legend>{latestEvaluations.length?latestEvaluations.map(item=><label key={item.id}><input type="checkbox" checked={decisionEvidence.includes(item.id)} onChange={event=>setDecisionEvidence(current=>event.target.checked?[...current,item.id]:current.filter(id=>id!==item.id))}/>{item.status} · {item.job_requirement_id.slice(0,8)}</label>):<p>No recorded requirement evaluations. Explain the available evidence in the reason.</p>}</fieldset><label>Remaining uncertainty<textarea required minLength={10} maxLength={3000} rows={3} value={uncertaintyText} onChange={event=>setUncertaintyText(event.target.value)} placeholder="Describe unresolved points, or state why none remain."/></label><label>Private HR notes (optional)<textarea maxLength={4000} rows={3} value={privateNotes} onChange={event=>setPrivateNotes(event.target.value)}/></label></>}{decision==='REJECTED'&&<label>Candidate-visible feedback (optional)<textarea minLength={10} maxLength={3000} rows={3} value={candidateFeedback} onChange={event=>setCandidateFeedback(event.target.value)} placeholder="Share only feedback approved for the candidate."/></label>}{finalDecision&&readiness?.status==='NEEDS_REVIEW'&&readiness.override_allowed&&<label>Why HR is overriding unresolved process issues<textarea required minLength={20} maxLength={2000} rows={3} value={overrideReason} onChange={event=>setOverrideReason(event.target.value)}/></label>}<button className="primary-button" disabled={busy || finalDecisionBlocked || !decision || rationale.trim().length < 20||(!['SCREENING','FINAL_REVIEW','HIRED'].includes(decision)&&uncertaintyText.trim().length<10)}>{busy ? 'Recording...' : 'Record HR action'}</button></form></Panel></>;
    return <Panel eyebrow="Activity" title="Application audit history"><div className="hr-history-list">{history.length ? history.map(item => <article key={item.id}><strong>{item.from_stage ? `${label(item.from_stage)} → ` : ''}{label(item.to_stage)}</strong><small>{new Date(item.changed_at).toLocaleString()}</small><p>{item.rationale}</p></article>) : <div className="directory-empty">No stage activity recorded yet.</div>}</div></Panel>;
  };

  return <DashboardLayout><div className="hr-evidence-workspace"><header className="workspace-header"><span className="eyebrow">HR Evidence Workspace</span><h1>{application.candidates.full_name}</h1><p>{application.vacancies.title} · {application.vacancies.department} · Applied {new Date(application.applied_at).toLocaleDateString()}</p><Link to={`/hr/jobs/${application.vacancies.id}/compare`}>Compare evidence for this job</Link></header><nav className="hr-workspace-tabs" aria-label="HR application workspace tabs">{tabs.map(tab => <button type="button" className={activeTab === tab ? 'is-active' : ''} onClick={() => setActiveTab(tab)} key={tab}>{tab}</button>)}</nav>{renderTab()}{activeTab === 'Overview' && <HRCheckpointActivity applicationId={application.id} vacancyId={application.vacancies.id} onNavigate={setActiveTab} />}{activeTab==='Overview'&&<HREvidenceAssistant applicationId={application.id}/>} {activeTab==='Decision'&&application.stage==='REJECTED'&&<Panel eyebrow="Candidate growth" title="Approve candidate-visible feedback"><p>This text appears in the candidate Growth Report. Use only feedback you intend to share. The private decision rationale stays restricted.</p><form className="hr-decision-form" onSubmit={event=>void publishFeedback(event)}><label>Feedback for candidate<textarea required minLength={10} maxLength={3000} rows={4} value={candidateFeedback} onChange={event=>setCandidateFeedback(event.target.value)}/></label><button className="primary-button" disabled={busy||candidateFeedback.trim().length<10}>{busy?'Publishing?':'Publish feedback'}</button></form></Panel>}{activeTab === 'Evidence' && <><HRResolutionPanel applicationId={application.id} vacancyId={application.vacancies.id} kind="Evidence" /><HRAIEvidencePanel applicationId={application.id} /></>}{(activeTab === 'Overview' || activeTab === 'Interview' || activeTab === 'Challenges') && <HRAIEvidencePanel applicationId={application.id} />}{activeTab === 'Interview' && <><HRInterviewPlan applicationId={application.id} vacancyId={application.vacancies.id}/><HRInterviewScheduling applicationId={application.id}/><HRInterviewPanel applicationId={application.id} /></>}</div></DashboardLayout>;
}



