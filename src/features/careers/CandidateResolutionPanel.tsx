import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';

type Kind = 'Evidence' | 'Requests' | 'Challenges' | 'Assessments';
type Requirement = { id: string; requirement_text: string; priority: 'REQUIRED'|'PREFERRED'; importance:string; category:string; evidence_expectations:string; allows_equivalent_evidence:boolean };
type Evidence = { id: string; requirement_id: string | null; evidence_text: string | null; evidence_url: string | null; document_id: string | null; status: string; created_at: string };
type Request = { id: string; requirement_id: string; request_text: string; request_reason:string|null;acceptable_response_types:string[]; status: string; due_at: string | null };
type Challenge = { id: string; requirement_id: string; statement: string; status: string; resolution: string | null };
type Assessment = { id: string; requirement_id: string; instructions: string; assignment_reason:string|null;rubric:string|null;expected_evidence:string|null;estimated_minutes:number|null; status: string; due_at: string | null };
type Evaluation = { job_requirement_id: string; status: string; reason: string; evidence_strength: string; uncertainty_summary: string | null; recommended_action: string; analysis_version: number };
type LibraryItem={id:string;title:string};
type ChallengeLink={challenge_id:string;library_id:string};

export function CandidateResolutionPanel({ applicationId, kind }: { applicationId: string; kind: Kind }) {
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [libraryItems,setLibraryItems]=useState<LibraryItem[]>([]);
  const [challengeLinks,setChallengeLinks]=useState<ChallengeLink[]>([]);
  const [selectedLibrary,setSelectedLibrary]=useState('');
  const [selectedRequirement, setSelectedRequirement] = useState('');
  const [selectedAssessment, setSelectedAssessment] = useState('');
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const { data: application, error: applicationError } = await supabase.from('applications')
      .select('id,vacancy_id').eq('id', applicationId).maybeSingle();
    if (applicationError || !application) { setError('This application is not available to your account.'); setLoading(false); return; }
    const [req, ev, outstanding, challenge, assessment, evaluation, library, linked] = await Promise.all([
      supabase.from('job_requirements').select('id,requirement_text,priority,importance,category,evidence_expectations,allows_equivalent_evidence').eq('vacancy_id', application.vacancy_id).eq('is_active', true).order('requirement_text'),
      supabase.from('candidate_evidence').select('id,requirement_id,evidence_text,evidence_url,document_id,status,created_at').eq('application_id', application.id).order('created_at', { ascending: false }),
      supabase.from('evidence_requests').select('id,requirement_id,request_text,request_reason,acceptable_response_types,status,due_at').eq('application_id', application.id).order('created_at', { ascending: false }),
      supabase.from('candidate_challenges').select('id,requirement_id,statement,status,resolution').eq('application_id', application.id).order('created_at', { ascending: false }),
      supabase.from('assessments').select('id,requirement_id,instructions,assignment_reason,rubric,expected_evidence,estimated_minutes,status,due_at').eq('application_id', application.id).order('created_at', { ascending: false }),
      supabase.from('requirement_evaluations').select('job_requirement_id,status,reason,evidence_strength,uncertainty_summary,recommended_action,analysis_version').eq('application_id', application.id).order('analysis_version', { ascending: false }),
      kind==='Challenges'?supabase.from('candidate_evidence_library').select('id,title').is('archived_at',null):Promise.resolve({data:[],error:null}),
      kind==='Challenges'?supabase.from('candidate_challenge_evidence').select('challenge_id,library_id'):Promise.resolve({data:[],error:null}),
    ]);
    const failure = req.error ?? ev.error ?? outstanding.error ?? challenge.error ?? assessment.error ?? evaluation.error ?? library.error ?? linked.error;
    if (failure) setError('Your evidence records could not be loaded. Please try again.');
    else {
      setRequirements((req.data ?? []) as Requirement[]);
      setEvidence((ev.data ?? []) as Evidence[]);
      setRequests((outstanding.data ?? []) as Request[]);
      setChallenges((challenge.data ?? []) as Challenge[]);
      setAssessments((assessment.data ?? []) as Assessment[]);
      setEvaluations((evaluation.data ?? []) as Evaluation[]);
      setLibraryItems((library.data??[]) as LibraryItem[]);setChallengeLinks((linked.data??[]) as ChallengeLink[]);
    }
    setLoading(false);
  }, [applicationId,kind]);
  useEffect(() => { const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer); }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    if (kind === 'Evidence') {
      const trimmedLink = link.trim();
      if (!text.trim() && !trimmedLink && !file) { setError('Add a description, link, or PDF.'); setBusy(false); return; }
      if (trimmedLink) {
        try { const url = new URL(trimmedLink); if (url.protocol !== 'https:' || !url.hostname.includes('.')) throw new Error(); }
        catch { setError('Enter a valid HTTPS link.'); setBusy(false); return; }
      }
      if (file && (file.type !== 'application/pdf' || file.size > 10 * 1024 * 1024)) {
        setError('Choose a PDF smaller than 10 MB.'); setBusy(false); return;
      }
      let submitError: { message: string } | null = null;
      if (file) {
        const form = new FormData(); form.set('applicationId', applicationId); form.set('requirementId', selectedRequirement);
        form.set('description', text.trim()); form.set('link', trimmedLink); form.set('file', file);
        const result = await supabase.functions.invoke('upload-evidence-document', { body: form });
        submitError = result.error ?? (result.data?.error ? { message: result.data.error } : null);
      } else {
        const result = await supabase.rpc('submit_candidate_evidence_v2', {
          p_application: applicationId, p_requirement: selectedRequirement, p_text: text.trim() || null,
          p_url: trimmedLink || null, p_document: null,
        });
        submitError = result.error;
      }
      if (submitError) setError(submitError.message);
      else { setText(''); setLink(''); setFile(null); setNotice('Evidence submitted for HR review.'); await load(); }
      setBusy(false); return;
    }
    const call = kind === 'Challenges'
      ? supabase.rpc('submit_candidate_challenge', { p_application: applicationId, p_requirement: selectedRequirement, p_statement: text.trim() })
        : supabase.rpc('submit_assessment_response', { p_assessment: selectedAssessment, p_response: text.trim() });
    const { data:resultId,error: submitError } = await call;
    if (submitError) setError(submitError.message);
    else {
      if(kind==='Challenges'&&selectedLibrary&&resultId){const {error:linkError}=await supabase.rpc('attach_candidate_challenge_evidence',{p_challenge:resultId,p_library:selectedLibrary});if(linkError)setError(`Challenge submitted, but the library evidence could not be linked: ${linkError.message}`);else setNotice('Challenge and supporting evidence submitted for HR review.');}
      else setNotice(`${kind === 'Challenges' ? 'Challenge' : 'Assessment response'} submitted for human HR review.`);
      setText('');setSelectedLibrary('');await load();
    }
    setBusy(false);
  }
  const requirementName = (id: string) => requirements.find(item => item.id === id)?.requirement_text ?? 'Job requirement';
  const evaluationFor = (requirementId: string) => evaluations.find(item => item.job_requirement_id === requirementId);
  const priorityGaps=requirements.filter(item=>item.priority==='REQUIRED'&&['HIGH','CRITICAL'].includes(item.importance)&&!['VERIFIED','SUPPORTED'].includes(evaluationFor(item.id)?.status??'UNKNOWN')).slice(0,4);
  const actionLabel = (action: string) => ({ ADD_PROJECT: 'Add project evidence', ADD_GITHUB: 'Add a GitHub repository', UPLOAD_DOCUMENT: 'Upload a supporting document', WRITE_EXPLANATION: 'Write an explanation', COMPLETE_ASSESSMENT: 'Complete an assessment', REVIEW_WITH_HR: 'Await HR review', RESOLVE_IN_INTERVIEW: 'Prepare to discuss this in interview', NO_ACTION: 'No action required' }[action] ?? 'Add supporting evidence');
  if (loading) return <div className="candidate-empty-state" role="status">Loading {kind.toLowerCase()}...</div>;
  return <section className="journey-panel candidate-resolution-panel">
    <div className="journey-panel-heading"><div><span className="careers-kicker">Hiring evidence resolution</span><h2>{kind}</h2></div></div>
    {error && <p className="career-form-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {kind === 'Evidence' && <><p>Choose a requirement below, then share a short explanation, a project link, or a PDF. HR reviews every submission.</p>{priorityGaps.length>0&&<div className="candidate-empty-state"><strong>Priority gaps to clarify</strong><span>Additional evidence would help clarify: {priorityGaps.map(item=>item.requirement_text).join(', ')}.</span></div>}<div className="requirement-list">{requirements.map(requirement => { const evaluation=evaluationFor(requirement.id); const linked=evidence.filter(item=>item.requirement_id===requirement.id); const status=evaluation?.status ?? 'UNKNOWN'; return <article className="requirement-card" key={requirement.id}><div className="requirement-heading"><div><span className="careers-kicker">Job requirement</span><h3>{requirement.requirement_text}</h3></div><span className={`evidence-badge evidence-${status.toLowerCase()}`}>{status}</span></div>{requirement.evidence_expectations&&<p className="candidate-safe-note"><strong>Expected evidence:</strong> {requirement.evidence_expectations}</p>}{requirement.allows_equivalent_evidence&&!['VERIFIED','SUPPORTED'].includes(status)&&<div className="requirement-evidence"><strong>Alternative practical evidence may be considered</strong><span>A relevant project, work sample, or experience may help clarify this requirement. HR must review it; this does not waive mandatory requirements. <Link to="/candidate/evidence">Use your Evidence Library</Link></span></div>}<div className="candidate-evidence-card-detail"><span><small>Supporting evidence</small><strong>{linked.length ? `${linked.length} item${linked.length===1?'':'s'}` : 'No supporting evidence yet'}</strong></span><span><small>Evidence strength</small><strong>{evaluation?.evidence_strength ?? 'Not assessed'}</strong></span></div><div className="requirement-evidence"><strong>What is still unclear</strong><span>{evaluation?.uncertainty_summary ?? (linked.length ? 'This evidence has not been evaluated yet.' : 'No evidence is linked to this requirement yet.')}</span></div><div className="requirement-actions"><span><strong>Next action:</strong> {actionLabel(evaluation?.recommended_action ?? 'WRITE_EXPLANATION')}</span></div>{linked.length > 0 && <div className="submitted-evidence"><strong>Your submissions</strong>{linked.map(item => <div key={item.id}><span>{item.evidence_text || (item.document_id ? 'PDF attached' : 'Link submitted')}</span>{item.evidence_url && <a href={item.evidence_url} target="_blank" rel="noopener noreferrer">Open submitted link</a>}{item.document_id && <span>Private PDF attached</span>}<small>{item.status === 'UNVERIFIED' ? 'Awaiting HR review' : item.status}</small></div>)}</div>}</article>; })}</div></>}
    {kind === 'Requests' && <>{requests.length ? requests.map(item => <article className="candidate-resolution-row" key={item.id}><strong>{requirementName(item.requirement_id)} · {item.status.replaceAll('_',' ')}</strong><p>{item.request_text}</p>{item.request_reason&&<p>Why HR is asking: {item.request_reason}</p>}<small>Accepted response: {item.acceptable_response_types?.join(', ')||'Explanation'}</small>{item.due_at && <small> · Due {new Date(item.due_at).toLocaleDateString()}</small>}</article>) : <p>No evidence requests are waiting.</p>}<p>Use the Evidence tab to respond to a request.</p></>}
    {kind === 'Challenges' && <>{challenges.length?challenges.map(item => <article className="candidate-resolution-row" key={item.id}><strong>{requirementName(item.requirement_id)} · {item.status}</strong><p>{item.statement}</p>{challengeLinks.filter(link=>link.challenge_id===item.id).map(link=><p key={link.library_id}><strong>Linked evidence:</strong> {libraryItems.find(source=>source.id===link.library_id)?.title??'Previously saved evidence'}</p>)}{item.resolution && <p><strong>HR response:</strong> {item.resolution}</p>}</article>):<p>No interpretation challenges yet.</p>}</>}
    {kind === 'Assessments' && <>{assessments.length ? assessments.map(item => <article className="candidate-resolution-row" key={item.id}><strong>{requirementName(item.requirement_id)} · {item.status}</strong><p><strong>Why this assessment:</strong> {item.assignment_reason??'No candidate-visible reason was recorded for this earlier assessment. Ask HR for clarification.'}</p><p>{item.instructions}</p>{item.rubric&&<p><strong>What HR will assess:</strong> {item.rubric}</p>}{item.expected_evidence&&<p><strong>Expected evidence:</strong> {item.expected_evidence}</p>}{item.estimated_minutes&&<p><strong>Estimated time:</strong> {item.estimated_minutes} minutes</p>}{item.due_at && <small>Due {new Date(item.due_at).toLocaleDateString()}</small>}</article>) : <p>No focused assessments are assigned.</p>}</>}
    {kind !== 'Requests' && (kind !== 'Assessments' || assessments.some(item => item.status === 'ASSIGNED')) && <form className="journey-lookup candidate-resolution-form" onSubmit={event => void submit(event)}>
      {kind === 'Evidence' && <div className="evidence-form-intro"><span className="careers-kicker">Share your work</span><h3>Submit evidence</h3><p>Pick the requirement your example supports. You can combine a description, link, and PDF in one submission.</p></div>}
      {kind === 'Assessments' ? <label>Assessment<select required value={selectedAssessment} onChange={event => setSelectedAssessment(event.target.value)}><option value="">Choose an assigned assessment</option>{assessments.filter(item => item.status === 'ASSIGNED').map(item => <option key={item.id} value={item.id}>{requirementName(item.requirement_id)}</option>)}</select></label>
        : <label>Job requirement<select required value={selectedRequirement} onChange={event => setSelectedRequirement(event.target.value)}><option value="">Choose a requirement</option>{requirements.map(item => <option key={item.id} value={item.id}>{item.requirement_text}</option>)}</select></label>}
      {kind==='Challenges'&&<label>Supporting evidence from your library (optional)<select value={selectedLibrary} onChange={event=>setSelectedLibrary(event.target.value)}><option value="">No library item</option>{libraryItems.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
      <label>{kind === 'Evidence' ? 'Describe what you did (optional)' : kind === 'Challenges' ? 'What should HR reconsider?' : 'Your assessment response'}<textarea required={kind !== 'Evidence'} minLength={kind === 'Evidence' ? 10 : 20} maxLength={kind === 'Assessments' ? 10000 : kind === 'Evidence' ? 6000 : 4000} rows={4} placeholder={kind === 'Evidence' ? 'Example: I designed the API endpoints, wrote tests, and deployed the project.' : undefined} value={text} onChange={event => setText(event.target.value)} /></label>
      {kind === 'Evidence' && <><label>Project or portfolio link (optional)<input type="url" maxLength={2048} placeholder="https://github.com/you/project" value={link} onChange={event => setLink(event.target.value)} /><small>Use an HTTPS link that HR can open.</small></label><label className="evidence-file-field">Attach a PDF (optional)<input type="file" accept="application/pdf,.pdf" onChange={event => setFile(event.target.files?.[0] ?? null)} /><small>{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : 'PDF only, up to 10 MB. Stored privately.'}</small></label></>}
      <button className="career-primary" disabled={busy || (!selectedRequirement && kind !== 'Assessments') || (!selectedAssessment && kind === 'Assessments')}>{busy ? 'Submitting...' : `Submit ${kind === 'Assessments' ? 'response' : kind.toLowerCase()}`}</button>
    </form>}
  </section>;
}
