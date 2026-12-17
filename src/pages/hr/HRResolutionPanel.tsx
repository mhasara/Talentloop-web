import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';

type Kind = 'Evidence' | 'Requests' | 'Challenges' | 'Assessments';
type Requirement = { id: string; requirement_text: string; importance:string; resolution_strategy:string };
type Evidence = { id: string; requirement_id: string | null; evidence_text: string | null; evidence_url: string | null; document_id: string | null; status: string };
type Request = { id: string; requirement_id: string; request_text: string; request_reason:string|null;acceptable_response_types:string[];due_at:string|null; status: string };
type Challenge = { id: string; requirement_id: string; statement: string; status: string; resolution: string | null;created_at:string };
type ChallengeEvaluation={job_requirement_id:string;status:string;reason:string;created_at:string;analysis_version:number};
type Assessment = { id: string; requirement_id: string; instructions: string; assignment_reason:string|null;rubric:string|null;expected_evidence:string|null;estimated_minutes:number|null; status: string };
type Submission = { id: string; assessment_id: string; response_text: string };
type LibraryItem={id:string;title:string;description:string;evidence_url:string|null;document_id:string|null;verification_state:string;requirement_id:string};

export function HRResolutionPanel({ applicationId, vacancyId, kind }: { applicationId: string; vacancyId: string; kind: Kind }) {
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [challengeEvaluations,setChallengeEvaluations]=useState<ChallengeEvaluation[]>([]);
  const [challengeLinks,setChallengeLinks]=useState<{challenge_id:string;library_id:string}[]>([]);
  const [challengeLibrary,setChallengeLibrary]=useState<{id:string;title:string;description:string}[]>([]);
  const [challengeRuns,setChallengeRuns]=useState<{source_id:string;output:{summary:string;findings:{status:string;uncertainty:string;minimum_action:string}[]}}[]>([]);
  const [libraryItems,setLibraryItems]=useState<LibraryItem[]>([]);
  const [libraryTarget,setLibraryTarget]=useState('');
  const [libraryStatus,setLibraryStatus]=useState('');
  const [libraryRationale,setLibraryRationale]=useState('');
  const [target, setTarget] = useState('');
  const [status, setStatus] = useState('');
  const [text, setText] = useState('');
  const [assessmentReason,setAssessmentReason]=useState('');
  const [rubric,setRubric]=useState(''),[expectedEvidence,setExpectedEvidence]=useState(''),[estimatedMinutes,setEstimatedMinutes]=useState(30);
  const [requestReason,setRequestReason]=useState(''),[requestTypes,setRequestTypes]=useState<string[]>(['WRITTEN_EXPLANATION']),[requestDue,setRequestDue]=useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const [req, ev, pending, challenge, assessment] = await Promise.all([
      supabase.from('job_requirements').select('id,requirement_text,importance,resolution_strategy').eq('vacancy_id', vacancyId).eq('is_active', true).order('requirement_text'),
      supabase.from('candidate_evidence').select('id,requirement_id,evidence_text,evidence_url,document_id,status').eq('application_id', applicationId).order('created_at', { ascending: false }),
      supabase.from('evidence_requests').select('id,requirement_id,request_text,request_reason,acceptable_response_types,due_at,status').eq('application_id', applicationId).order('created_at', { ascending: false }),
      supabase.from('candidate_challenges').select('id,requirement_id,statement,status,resolution,created_at').eq('application_id', applicationId).order('created_at', { ascending: false }),
      supabase.from('assessments').select('id,requirement_id,instructions,assignment_reason,rubric,expected_evidence,estimated_minutes,status').eq('application_id', applicationId).order('created_at', { ascending: false }),
    ]);
    const failure = req.error ?? ev.error ?? pending.error ?? challenge.error ?? assessment.error;
    if (failure) { setError('Evidence resolution records could not be loaded.'); return; }
    setRequirements((req.data ?? []) as Requirement[]); setEvidence((ev.data ?? []) as Evidence[]);
    setRequests((pending.data ?? []) as Request[]); setChallenges((challenge.data ?? []) as Challenge[]);
    if(kind==='Challenges'){
      const [evaluationRows,linked,drafts]=await Promise.all([
        supabase.from('requirement_evaluations').select('job_requirement_id,status,reason,created_at,analysis_version').eq('application_id',applicationId).order('analysis_version',{ascending:true}),
        supabase.from('candidate_challenge_evidence').select('challenge_id,library_id').in('challenge_id',(challenge.data??[]).map(item=>item.id).length?(challenge.data??[]).map(item=>item.id):['00000000-0000-0000-0000-000000000000']),
        supabase.from('ai_analysis_runs').select('source_id,output').eq('application_id',applicationId).eq('service','CHALLENGE_REANALYSIS').eq('status','NEEDS_REVIEW').order('created_at',{ascending:false}).limit(20),
      ]);
      if(evaluationRows.error||linked.error||drafts.error)setError('Challenge review history could not be loaded.');
      setChallengeEvaluations((evaluationRows.data??[]) as ChallengeEvaluation[]);setChallengeLinks(linked.data??[]);setChallengeRuns((drafts.data??[]) as typeof challengeRuns);
      if(linked.data?.length){const library=await supabase.from('candidate_evidence_library').select('id,title,description').in('id',linked.data.map(item=>item.library_id));if(library.error)setError('Attached challenge evidence could not be loaded.');else setChallengeLibrary(library.data??[]);}else setChallengeLibrary([]);
    }
    if(kind==='Evidence') {
      const usage=await supabase.from('candidate_evidence_library_links').select('library_id,requirement_id').eq('application_id',applicationId);
      if(usage.error)setError('Reusable evidence links could not be loaded.');
      else if(usage.data?.length){
        const result=await supabase.from('candidate_evidence_library').select('id,title,description,evidence_url,document_id,verification_state').in('id',usage.data.map(item=>item.library_id));
        if(result.error)setError('Reusable evidence could not be loaded.');
        else setLibraryItems((result.data??[]).flatMap(item=>usage.data.filter(link=>link.library_id===item.id).map(link=>({...item,requirement_id:link.requirement_id}))));
      } else setLibraryItems([]);
    }
    const assessmentRows = (assessment.data ?? []) as Assessment[];
    setAssessments(assessmentRows);
    if (assessmentRows.length) {
      const result = await supabase.from('assessment_submissions').select('id,assessment_id,response_text').in('assessment_id', assessmentRows.map(item => item.id));
      if (result.error) setError('Assessment submissions could not be loaded.');
      else setSubmissions((result.data ?? []) as Submission[]);
    } else setSubmissions([]);
  }, [applicationId, vacancyId, kind]);
  useEffect(() => { const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer); }, [load]);
  const requirementName = (id: string | null) => requirements.find(item => item.id === id)?.requirement_text ?? 'Job requirement';
  async function openDocument(documentId: string) {
    setError('');
    const { data, error: accessError } = await supabase.functions.invoke('candidate-document-access', { body: { documentId } });
    if (accessError || !data?.url) { setError('Private document could not be opened.'); return; }
    window.open(data.url, '_blank', 'noopener,noreferrer');
  }
  async function openLibraryDocument(libraryId:string){
    setError('');const {data,error:accessError}=await supabase.functions.invoke('candidate-library-document-access',{body:{libraryId,applicationId}});
    if(accessError||!data?.url){setError('Private library document could not be opened.');return;}
    window.open(data.url,'_blank','noopener,noreferrer');
  }
  async function reviewLibrary(event:FormEvent){
    event.preventDefault();setBusy(true);setError('');setNotice('');
    const {error:reviewError}=await supabase.rpc('review_candidate_library_item',{p_library:libraryTarget,p_application:applicationId,p_status:libraryStatus,p_rationale:libraryRationale.trim()});
    if(reviewError)setError(reviewError.message);else {setNotice('Reusable evidence review recorded.');setLibraryTarget('');setLibraryRationale('');await load();}
    setBusy(false);
  }
  async function reviewRequest(id:string,nextStatus:string){
    const reason=window.prompt('Record a job-related reason for this request update:');
    if(!reason||reason.trim().length<10)return;
    setBusy(true);setError('');
    const {error:reviewError}=await supabase.rpc('review_evidence_request',{p_request:id,p_status:nextStatus,p_reason:reason.trim()});
    if(reviewError)setError(reviewError.message);else {setNotice('Request status updated and audited.');await load();}
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    const request = kind === 'Evidence'
      ? supabase.rpc('verify_candidate_evidence', { p_evidence: target, p_status: status, p_rationale: text.trim() })
      : kind === 'Requests'
        ? supabase.rpc('request_candidate_evidence_v2', { p_application: applicationId, p_requirement: target, p_text: text.trim(),p_reason:requestReason.trim(),p_types:requestTypes,p_due:requestDue?new Date(requestDue).toISOString():null })
        : kind === 'Challenges'
          ? supabase.rpc('review_candidate_challenge_v2', { p_challenge: target, p_status: status, p_resolution: text.trim() })
          : status === 'ASSIGN'
            ? supabase.rpc('assign_candidate_assessment_v3', { p_application: applicationId, p_requirement: target, p_instructions: text.trim(), p_reason:assessmentReason.trim(),p_rubric:rubric.trim(),p_expected_evidence:expectedEvidence.trim(),p_minutes:estimatedMinutes })
            : supabase.rpc('evaluate_assessment', { p_submission: target, p_outcome: status, p_rationale: text.trim() });
    const { error: saveError } = await request;
    if (saveError) setError(saveError.message);
    else { setNotice('Recorded with an audit event.'); setTarget(''); setText('');setAssessmentReason('');setRubric('');setExpectedEvidence('');setRequestReason('');setRequestTypes(['WRITTEN_EXPLANATION']);setRequestDue(''); await load(); }
    setBusy(false);
  }

  const targets = kind === 'Evidence' ? evidence.filter(item => item.status === 'UNVERIFIED').map(item => ({ id: item.id, name: `${requirementName(item.requirement_id)}: ${item.evidence_text?.slice(0, 80) ?? 'Document'}` }))
    : kind === 'Challenges' ? challenges.filter(item => item.status === 'OPEN').map(item => ({ id: item.id, name: `${requirementName(item.requirement_id)}: ${item.statement.slice(0, 80)}` }))
      : kind === 'Assessments' && status !== 'ASSIGN' ? submissions.map(item => ({ id: item.id, name: `${requirementName(assessments.find(row => row.id === item.assessment_id)?.requirement_id ?? null)}: ${item.response_text.slice(0, 80)}` }))
        : requirements.filter(item=>kind!=='Assessments'||status!=='ASSIGN'||(['HIGH','CRITICAL'].includes(item.importance)&&item.resolution_strategy==='FOCUSED_ASSESSMENT')).map(item => ({ id: item.id, name: item.requirement_text }));
  return <section className="admin-card hr-evidence-panel">
    <div className="section-heading"><div><span className="eyebrow">Human resolution</span><h2>{kind}</h2></div></div>
    {error && <p className="error-banner" role="alert">{error}</p>}{notice && <p className="success-banner" role="status">{notice}</p>}
    {kind === 'Evidence' && (evidence.length ? evidence.map(item => <article className="hr-history-list" key={item.id}><strong>{requirementName(item.requirement_id)} · {item.status}</strong><p>{item.evidence_text ?? 'Supporting material submitted'}</p>{item.evidence_url && <p><a href={item.evidence_url} target="_blank" rel="noopener noreferrer">Open candidate link</a></p>}{item.document_id && <button type="button" className="secondary-button" onClick={() => void openDocument(item.document_id!)}>Open private PDF</button>}</article>) : <p>No candidate evidence submitted yet.</p>)}
    {kind==='Evidence'&&<div className="hr-library-evidence"><h3>Reusable evidence linked to this application</h3>{libraryItems.length?libraryItems.map(item=><article className="hr-history-list" key={`${item.id}-${item.requirement_id}`}><strong>{requirementName(item.requirement_id)} ? {item.title} ? {item.verification_state}</strong><p>{item.description}</p>{item.evidence_url&&<a href={item.evidence_url} target="_blank" rel="noopener noreferrer">Open candidate link</a>}{item.document_id&&<button type="button" className="secondary-button" onClick={()=>void openLibraryDocument(item.id)}>Open private PDF</button>}</article>):<p>No library items linked yet.</p>}{libraryItems.some(item=>item.verification_state==='UNVERIFIED')&&<form className="hr-decision-form" onSubmit={event=>void reviewLibrary(event)}><label>Library item<select required value={libraryTarget} onChange={event=>setLibraryTarget(event.target.value)}><option value="">Choose item</option>{libraryItems.filter(item=>item.verification_state==='UNVERIFIED').map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label><label>Outcome<select required value={libraryStatus} onChange={event=>setLibraryStatus(event.target.value)}><option value="">Choose outcome</option><option value="VERIFIED">Verified</option><option value="REJECTED">Not verified</option></select></label><label>Job-related rationale<textarea required minLength={20} maxLength={4000} rows={3} value={libraryRationale} onChange={event=>setLibraryRationale(event.target.value)}/></label><button className="primary-button" disabled={busy||!libraryTarget||!libraryStatus}>Record review</button></form>}</div>}
    {kind === 'Requests' && (requests.length ? requests.map(item => <article className="hr-history-list" key={item.id}><strong>{requirementName(item.requirement_id)} · {item.status}</strong><p>{item.request_text}</p>{item.request_reason&&<p>Why requested: {item.request_reason}</p>}<small>Accepted: {item.acceptable_response_types?.join(', ')||'Explanation'}{item.due_at?` · Due ${new Date(item.due_at).toLocaleDateString()}`:''}</small><div className="candidate-library-actions">{['SUBMITTED','RESPONDED'].includes(item.status)&&<button type="button" disabled={busy} onClick={()=>void reviewRequest(item.id,'UNDER_REVIEW')}>Mark under review</button>}{['SUBMITTED','RESPONDED','UNDER_REVIEW'].includes(item.status)&&<button type="button" disabled={busy} onClick={()=>void reviewRequest(item.id,'RESOLVED')}>Resolve request</button>}{item.status==='OPEN'&&<button type="button" disabled={busy} onClick={()=>void reviewRequest(item.id,'CANCELLED')}>Cancel request</button>}</div></article>) : <p>No evidence requests yet.</p>)}
    {kind === 'Challenges' && (challenges.length ? challenges.map(item => {const history=challengeEvaluations.filter(row=>row.job_requirement_id===item.requirement_id).sort((a,b)=>a.analysis_version-b.analysis_version);const original=history.filter(row=>Date.parse(row.created_at)<=Date.parse(item.created_at)).at(-1);const current=history.at(-1);const draft=challengeRuns.find(row=>row.source_id===item.id);const attached=challengeLinks.filter(row=>row.challenge_id===item.id).map(row=>challengeLibrary.find(source=>source.id===row.library_id)).filter(source=>source!==undefined);return <article className="hr-history-list" key={item.id}><strong>{requirementName(item.requirement_id)} · {item.status.replaceAll('_',' ')}</strong><p><strong>Original interpretation:</strong> {original?`${original.status}: ${original.reason}`:'No original structured evaluation was recorded.'}</p><p><strong>Candidate explanation:</strong> {item.statement}</p>{attached.length>0&&<div><strong>New evidence attached:</strong>{attached.map(source=><p key={source.id}>{source.title}: {source.description}</p>)}</div>}<p><strong>Current evidence state:</strong> {current?`${current.status}: ${current.reason}`:'No current evaluation recorded.'}</p>{draft&&<p><strong>AI re-analysis draft:</strong> {draft.output.summary} {draft.output.findings?.[0]?.uncertainty}</p>}{item.resolution && <p><strong>HR response:</strong> {item.resolution}</p>}</article>;} ) : <p>No candidate challenges yet.</p>)}
    {kind === 'Assessments' && (assessments.length ? assessments.map(item => <article className="hr-history-list" key={item.id}><strong>{requirementName(item.requirement_id)} · {item.status}</strong>{item.assignment_reason&&<p><strong>Candidate-visible reason:</strong> {item.assignment_reason}</p>}<p>{item.instructions}</p>{item.rubric&&<p><strong>Rubric:</strong> {item.rubric}</p>}{item.expected_evidence&&<p><strong>Expected evidence:</strong> {item.expected_evidence}</p>}{item.estimated_minutes&&<p><strong>Estimated duration:</strong> {item.estimated_minutes} minutes</p>}{submissions.filter(row => row.assessment_id === item.id).map(row => <p key={row.id}><strong>Candidate response:</strong> {row.response_text}</p>)}</article>) : <p>No focused assessments yet.</p>)}
    <form className="hr-decision-form" onSubmit={event => void submit(event)}>
      {kind === 'Assessments' && <label>Action<select value={status} onChange={event => { setStatus(event.target.value); setTarget(''); }} required><option value="">Choose action</option><option value="ASSIGN">Assign assessment</option><option value="SUPPORTED">Evaluate: supported</option><option value="PARTIAL">Evaluate: partial</option><option value="UNVERIFIED">Evaluate: unverified</option><option value="CONTRADICTORY">Evaluate: contradictory</option></select></label>}
      <label>{kind === 'Evidence' ? 'Evidence to review' : kind === 'Challenges' ? 'Challenge to review' : kind === 'Assessments' && status !== 'ASSIGN' ? 'Submission to evaluate' : 'Job requirement'}<select value={target} onChange={event => setTarget(event.target.value)} required><option value="">Choose one</option>{targets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {(kind === 'Evidence' || kind === 'Challenges') && <label>Outcome<select value={status} onChange={event => setStatus(event.target.value)} required><option value="">Choose outcome</option>{(kind === 'Evidence' ? ['VERIFIED','REJECTED'] : ['ACCEPTED','PARTIALLY_ACCEPTED','DECLINED']).map(value => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select></label>}
      {kind==='Assessments'&&status==='ASSIGN'&&<label>Why this assessment is necessary<textarea required minLength={20} maxLength={1000} rows={3} value={assessmentReason} onChange={event=>setAssessmentReason(event.target.value)} placeholder="Explain the unresolved important requirement and why an evidence request is insufficient."/></label>}
      {kind==='Assessments'&&status==='ASSIGN'&&<><label>Evidence rubric<textarea required minLength={20} maxLength={4000} rows={3} value={rubric} onChange={event=>setRubric(event.target.value)} placeholder="Describe what HR will look for in the response."/></label><label>Expected evidence<textarea required minLength={20} maxLength={4000} rows={3} value={expectedEvidence} onChange={event=>setExpectedEvidence(event.target.value)}/></label><label>Estimated minutes<input required type="number" min={10} max={240} value={estimatedMinutes} onChange={event=>setEstimatedMinutes(Number(event.target.value))}/></label></>}
      {kind==='Requests'&&<><label>Why this evidence is needed<textarea required minLength={10} maxLength={2000} rows={3} value={requestReason} onChange={event=>setRequestReason(event.target.value)}/></label><fieldset><legend>Acceptable response types</legend>{['WRITTEN_EXPLANATION','PROJECT','GITHUB','PORTFOLIO','CERTIFICATE','DOCUMENT','PROJECT_REPORT','WORK_SAMPLE'].map(type=><label key={type}><input type="checkbox" checked={requestTypes.includes(type)} onChange={event=>setRequestTypes(current=>event.target.checked?[...current,type]:current.filter(value=>value!==type))}/>{type.replaceAll('_',' ')}</label>)}</fieldset><label>Optional deadline<input type="datetime-local" value={requestDue} onChange={event=>setRequestDue(event.target.value)}/></label></>}
      <label>{kind === 'Requests' ? 'Focused evidence request' : kind === 'Assessments' && status === 'ASSIGN' ? 'Assessment instructions' : 'Job-related rationale'}<textarea required minLength={kind === 'Requests' ? 10 : 20} maxLength={kind === 'Assessments' && status === 'ASSIGN' ? 6000 : 4000} rows={4} value={text} onChange={event => setText(event.target.value)} /></label>
      <button className="primary-button" disabled={busy || !target || (kind !== 'Requests' && !status) || (kind==='Requests'&&(!requestTypes.length||requestReason.trim().length<10))}>{busy ? 'Saving...' : 'Record human action'}</button>
    </form>
  </section>;
}
