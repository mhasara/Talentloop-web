import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import type { CandidateJourney } from './careersApi';

type Item={id:string;title:string;description:string;evidence_type:string;related_capabilities:string[];evidence_url:string|null;document_id:string|null;verification_state:string;created_at:string};
type LinkRow={library_id:string;application_id:string;requirement_id:string};
type Requirement={id:string;requirement_text:string};
type Suggestion={id:string;application_id:string;library_id:string;capability:string;rationale:string;status:string};
type LinkSuggestion={id:string;application_id:string;library_id:string;requirement_id:string;relationship:string;rationale:string};
const types=['PROJECT','GITHUB','PORTFOLIO','CERTIFICATE','DOCUMENT','PROJECT_REPORT','WORK_SAMPLE','WRITTEN_EXPLANATION'];
const blank={id:'',title:'',description:'',evidence_type:'PROJECT',related_capabilities:'',evidence_url:'',document_id:''};

export function CandidateEvidenceLibrary({journey}:{journey:CandidateJourney}) {
  const [items,setItems]=useState<Item[]>([]);
  const [links,setLinks]=useState<LinkRow[]>([]);
  const [form,setForm]=useState(blank);
  const [applicationId,setApplicationId]=useState('');
  const [requirementId,setRequirementId]=useState('');
  const [requirements,setRequirements]=useState<Requirement[]>([]);
  const [suggestions,setSuggestions]=useState<Suggestion[]>([]);
  const [linkSuggestions,setLinkSuggestions]=useState<LinkSuggestion[]>([]);
  const [suggestedRequirementNames,setSuggestedRequirementNames]=useState<Record<string,string>>({});
  const [selectedItem,setSelectedItem]=useState('');
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const load=useCallback(async()=>{
    const {data:{user}}=await supabase.auth.getUser();if(!user){setError('Sign in to see your evidence library.');setLoading(false);return;}
    const {data:candidate,error:candidateError}=await supabase.from('candidates').select('id').eq('auth_user_id',user.id).maybeSingle();
    if(candidateError||!candidate){setError('Candidate profile unavailable.');setLoading(false);return;}
    const [library,usage,discovery,semantic]=await Promise.all([
      supabase.from('candidate_evidence_library').select('id,title,description,evidence_type,related_capabilities,evidence_url,document_id,verification_state,created_at').eq('candidate_id',candidate.id).is('archived_at',null).order('created_at',{ascending:false}),
      supabase.from('candidate_evidence_library_links').select('library_id,application_id,requirement_id').in('application_id',journey.applications.map(item=>item.id).length?journey.applications.map(item=>item.id):['00000000-0000-0000-0000-000000000000']),
      supabase.from('candidate_capability_suggestions').select('id,application_id,library_id,capability,rationale,status').eq('candidate_id',candidate.id).eq('status','SUGGESTED').order('created_at',{ascending:false}),
      supabase.from('candidate_requirement_link_suggestions').select('id,application_id,library_id,requirement_id,relationship,rationale').eq('candidate_id',candidate.id).eq('status','SUGGESTED').order('created_at',{ascending:false}),
    ]);
    if(library.error||usage.error||discovery.error||semantic.error)setError('Evidence library could not be loaded.');
    else {setItems((library.data??[]) as Item[]);setLinks((usage.data??[]) as LinkRow[]);setSuggestions((discovery.data??[]) as Suggestion[]);setLinkSuggestions((semantic.data??[]) as LinkSuggestion[]);
      if(semantic.data?.length){const names=await supabase.from('job_requirements').select('id,requirement_text').in('id',semantic.data.map(item=>item.requirement_id));if(!names.error)setSuggestedRequirementNames(Object.fromEntries((names.data??[]).map(item=>[item.id,item.requirement_text])));}
    }
    setLoading(false);
  },[journey.applications]);
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer);},[load]);
  useEffect(()=>{if(!applicationId)return;let active=true;void supabase.from('applications').select('vacancy_id').eq('id',applicationId).maybeSingle().then(async ({data})=>{
    if(!data||!active)return;const result=await supabase.from('job_requirements').select('id,requirement_text').eq('vacancy_id',data.vacancy_id).eq('is_active',true).order('requirement_text');if(active)setRequirements((result.data??[]) as Requirement[]);
  });return()=>{active=false;};},[applicationId]);
  async function save(event:FormEvent){
    event.preventDefault();setBusy(true);setError('');setNotice('');
    const {error:saveError}=await supabase.rpc('save_candidate_library_item',{
      p_id:form.id||null,p_type:form.evidence_type,p_title:form.title.trim(),p_description:form.description.trim(),
      p_capabilities:form.related_capabilities.split(',').map(item=>item.trim()).filter(Boolean),
      p_url:form.evidence_url.trim()||null,p_document:form.document_id||null,
    });
    if(saveError)setError(saveError.message);else {setForm(blank);setNotice('Evidence saved. HR verification is separate.');await load();}
    setBusy(false);
  }
  async function archive(id:string){
    setBusy(true);setError('');const {error:archiveError}=await supabase.rpc('archive_candidate_library_item',{p_id:id});
    if(archiveError)setError(archiveError.message);else {setNotice('Item archived. Existing application links remain in history.');await load();}
    setBusy(false);
  }
  async function reuse(event:FormEvent){
    event.preventDefault();if(!selectedItem||!applicationId||!requirementId)return;
    setBusy(true);setError('');setNotice('');
    const {error:linkError}=await supabase.rpc('link_candidate_library_item',{p_library:selectedItem,p_application:applicationId,p_requirement:requirementId});
    if(linkError)setError(linkError.message);else {setNotice('Evidence linked to this requirement for HR review.');await load();}
    setBusy(false);
  }
  async function openDocument(id:string){
    const {data,error:accessError}=await supabase.functions.invoke('candidate-library-document-access',{body:{libraryId:id}});
    if(accessError||!data?.url){setError(data?.error??'Private document could not be opened.');return;}
    window.open(data.url,'_blank','noopener,noreferrer');
  }
  async function findCapabilities(){
    if(!applicationId){setError('Choose an active application below first.');return;}
    setBusy(true);setError('');setNotice('');
    const {data,error:scanError}=await supabase.functions.invoke('find-hidden-capabilities',{body:{applicationId}});
    if(scanError||data?.error)setError(data?.error??'Capability discovery is unavailable.');
    else {setNotice(data?.message??'Potential capabilities reviewed. Confirm only suggestions that reflect your work.');await load();}
    setBusy(false);
  }
  async function decideSuggestion(id:string,confirm:boolean){
    setBusy(true);setError('');setNotice('');
    const {error:decisionError}=await supabase.rpc('decide_candidate_capability_suggestion',{p_id:id,p_confirm:confirm});
    if(decisionError)setError(decisionError.message);else {setNotice(confirm?'Capability added as a candidate claim for HR review. It is not verified yet.':'Suggestion ignored.');await load();}
    setBusy(false);
  }
  async function decideLink(id:string,confirm:boolean){
    setBusy(true);setError('');setNotice('');
    const {error:decisionError}=await supabase.rpc('decide_candidate_requirement_link_suggestion',{p_id:id,p_confirm:confirm});
    if(decisionError)setError(decisionError.message);else {setNotice(confirm?'Evidence linked for HR review. This does not verify or waive the requirement.':'Suggested link ignored.');await load();}
    setBusy(false);
  }
  return <section className="journey-panel candidate-library"><div className="journey-panel-heading"><div><span className="careers-kicker">Reusable evidence</span><h2>Evidence Library</h2></div></div>
    <p>Keep a project, document, or explanation ready for relevant applications. Linked evidence remains in history if you later edit or archive an item.</p>
    {error&&<p className="career-form-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {loading?<p role="status">Loading evidence…</p>:items.length?<div className="requirement-list">{items.map(item=><article className="requirement-card" key={item.id}><div className="requirement-heading"><div><span className="careers-kicker">{item.evidence_type.replaceAll('_',' ')}</span><h3>{item.title}</h3></div><span className={`evidence-badge evidence-${item.verification_state.toLowerCase()}`}>{item.verification_state}</span></div><p>{item.description}</p><small>{item.related_capabilities.join(', ')||'No capability labels'} · Added {new Date(item.created_at).toLocaleDateString()} · Used by {new Set(links.filter(link=>link.library_id===item.id).map(link=>link.application_id)).size} application(s)</small><div className="candidate-library-actions">{item.evidence_url&&<a href={item.evidence_url} target="_blank" rel="noopener noreferrer">Open link</a>}{item.document_id&&<button type="button" onClick={()=>void openDocument(item.id)}>Open private PDF</button>}<button type="button" onClick={()=>setForm({id:item.id,title:item.title,description:item.description,evidence_type:item.evidence_type,related_capabilities:item.related_capabilities.join(', '),evidence_url:item.evidence_url??'',document_id:item.document_id??''})}>Edit metadata</button><button type="button" disabled={busy} onClick={()=>void archive(item.id)}>Archive</button></div></article>)}</div>:<p className="candidate-empty-state">No reusable evidence yet. Add a project, work sample, or explanation below.</p>}
    <form className="evidence-profile-editor" onSubmit={event=>void save(event)}><h3>{form.id?'Edit evidence':'Add reusable evidence'}</h3><p>Files already attached to your applications can be selected here. They remain private.</p><label>Title<input required minLength={3} maxLength={160} value={form.title} onChange={event=>setForm(current=>({...current,title:event.target.value}))}/></label><label>Type<select value={form.evidence_type} onChange={event=>setForm(current=>({...current,evidence_type:event.target.value}))}>{types.map(type=><option key={type} value={type}>{type.replaceAll('_',' ')}</option>)}</select></label><label>Description<textarea required minLength={10} maxLength={4000} rows={3} value={form.description} onChange={event=>setForm(current=>({...current,description:event.target.value}))}/></label><label>Related capabilities, separated by commas<input maxLength={2000} value={form.related_capabilities} onChange={event=>setForm(current=>({...current,related_capabilities:event.target.value}))}/></label><label>HTTPS URL (optional)<input type="url" maxLength={2048} value={form.evidence_url} onChange={event=>setForm(current=>({...current,evidence_url:event.target.value}))}/></label><label>Private PDF already submitted (optional)<select value={form.document_id} onChange={event=>setForm(current=>({...current,document_id:event.target.value}))}><option value="">No file</option>{journey.documents.map(document=><option key={document.id} value={document.id}>{document.original_name}</option>)}</select></label><div className="evidence-profile-editor-actions"><button className="career-primary" disabled={busy}>{busy?'Saving…':'Save evidence'}</button>{form.id&&<button type="button" onClick={()=>setForm(blank)}>Cancel edit</button>}</div></form>
    {items.length>0&&<form className="evidence-profile-editor" onSubmit={event=>void reuse(event)}><h3>Reuse evidence in an application</h3><p>Choose an active application and the requirement this item supports. HR will review the link.</p><label>Evidence<select required value={selectedItem} onChange={event=>setSelectedItem(event.target.value)}><option value="">Choose evidence</option>{items.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label><label>Application<select required value={applicationId} onChange={event=>{setApplicationId(event.target.value);setRequirementId('');setRequirements([]);}}><option value="">Choose application</option>{journey.applications.filter(item=>!['HIRED','REJECTED','WITHDRAWN'].includes(item.stage)).map(item=><option key={item.id} value={item.id}>{item.vacancy_title}</option>)}</select></label><label>Job requirement<select required value={requirementId} onChange={event=>setRequirementId(event.target.value)}><option value="">Choose requirement</option>{requirements.map(item=><option key={item.id} value={item.id}>{item.requirement_text}</option>)}</select></label><div className="evidence-profile-editor-actions"><button className="career-primary" disabled={busy||!selectedItem||!applicationId||!requirementId}>Link evidence</button></div></form>}
    {items.length>0&&<div className="candidate-empty-state"><strong>Potential capabilities found</strong><span>Choose an active application above, then ask the system to look for capabilities demonstrated by your library evidence but not already named. You decide whether to add any suggestion.</span><button type="button" disabled={busy||!applicationId} onClick={()=>void findCapabilities()}>{busy?'Reviewing…':'Find potential capabilities'}</button>{suggestions.map(item=><div className="requirement-card" key={item.id}><strong>{item.capability}</strong><p>{item.rationale}</p><small>Evidence: {items.find(source=>source.id===item.library_id)?.title??'Previously saved library item'}</small><div className="candidate-library-actions"><button type="button" disabled={busy} onClick={()=>void decideSuggestion(item.id,true)}>Add to Evidence Passport</button><button type="button" disabled={busy} onClick={()=>void decideSuggestion(item.id,false)}>Ignore</button></div></div>)}{linkSuggestions.map(item=><div className="requirement-card" key={item.id}><strong>{item.relationship==='ALTERNATIVE'?'Possible alternative evidence':'Possible related evidence'}: {suggestedRequirementNames[item.requirement_id]??'Job requirement'}</strong><p>{item.rationale}</p><small>Evidence: {items.find(source=>source.id===item.library_id)?.title??'Previously saved library item'}. HR review is required.</small><div className="candidate-library-actions"><button type="button" disabled={busy} onClick={()=>void decideLink(item.id,true)}>Link this evidence</button><button type="button" disabled={busy} onClick={()=>void decideLink(item.id,false)}>Ignore</button></div></div>)}</div>}
  </section>;
}
