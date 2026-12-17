import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { CandidateEvidenceAssistant } from './CandidateEvidenceAssistant';
import type { CandidateJourney } from './careersApi';

type ProfileData = {
  professionalTitle:string; summary:string; education:string; experience:string[]; projects:string[];
  skills:string[]; certifications:string[]; technologies:string[]; achievements:string[];
  githubUrl:string; linkedinUrl:string; portfolioUrl:string;
};
type Interpretation = {id:string;application_id:string;original_extraction:Record<string,unknown>;candidate_corrections:Record<string,unknown>;created_at:string};
type Revision = {id:string;interpretation_id:string;revision_number:number;corrected_data:Record<string,unknown>;created_at:string};
const listFields = ['experience','projects','skills','certifications','technologies','achievements'] as const;
const textFields = ['professionalTitle','summary','education','githubUrl','linkedinUrl','portfolioUrl'] as const;

function asText(value:unknown,max=2000) { return typeof value==='string' ? value.slice(0,max) : ''; }
function asList(value:unknown) { return Array.isArray(value) ? value.filter((item):item is string=>typeof item==='string').slice(0,30).map(item=>item.slice(0,500)) : []; }
function normalize(source:Record<string,unknown>):ProfileData {
  return {professionalTitle:asText(source.professionalTitle,160),summary:asText(source.summary,1200),education:asText(source.education),
    experience:asList(source.experience),projects:asList(source.projects),skills:asList(source.skills),
    certifications:asList(source.certifications),technologies:asList(source.technologies),achievements:asList(source.achievements),
    githubUrl:asText(source.githubUrl,500),linkedinUrl:asText(source.linkedinUrl,500),portfolioUrl:asText(source.portfolioUrl,500)};
}
function isSafeLink(value:string) { try { const url=new URL(value); return url.protocol==='https:'; } catch { return false; } }

export function CandidateEvidenceProfile({journey,onSignOut}:{journey:CandidateJourney;onSignOut:()=>Promise<void>}) {
  const [interpretations,setInterpretations]=useState<Interpretation[]>([]);
  const [revisions,setRevisions]=useState<Revision[]>([]);
  const [selectedId,setSelectedId]=useState('');
  const [draft,setDraft]=useState<ProfileData|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [signingOut,setSigningOut]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const applicationIds=useMemo(()=>journey.applications.map(item=>item.id),[journey.applications]);
  useEffect(()=>{
    if (!loading && window.location.hash==='#cv-interpretation') {
      window.requestAnimationFrame(()=>document.getElementById('cv-interpretation')?.scrollIntoView({block:'start'}));
    }
  },[loading]);
  useEffect(()=>{
    let active=true;
    async function load() {
      if (!applicationIds.length) {setLoading(false);return;}
      const interpretationResult=await supabase.from('application_cv_interpretations')
        .select('id,application_id,original_extraction,candidate_corrections,created_at')
        .in('application_id',applicationIds).order('created_at',{ascending:false});
      if (!active) return;
      if (interpretationResult.error) {setError('CV interpretations could not be loaded.');setLoading(false);return;}
      const rows=(interpretationResult.data??[]) as Interpretation[];
      setInterpretations(rows);setSelectedId(current=>current||rows[0]?.id||'');
      if (rows.length) {
        const result=await supabase.from('cv_interpretation_revisions')
          .select('id,interpretation_id,revision_number,corrected_data,created_at')
          .in('interpretation_id',rows.map(item=>item.id)).order('revision_number',{ascending:false});
        if (!active) return;
        if (result.error) setError('CV correction history could not be loaded.');
        else setRevisions((result.data??[]) as Revision[]);
      }
      setLoading(false);
    }
    void load();return()=>{active=false;};
  },[applicationIds]);
  const selected=interpretations.find(item=>item.id===selectedId)??interpretations[0];
  const latest=revisions.find(item=>item.interpretation_id===selected?.id);
  const profile=selected ? normalize(latest?.corrected_data??selected.candidate_corrections) : null;
  const original=selected ? normalize(selected.original_extraction) : null;
  const name=`${journey.profile.first_name??''} ${journey.profile.last_name??''}`.trim()||journey.candidate_name;
  const application=journey.applications.find(item=>item.id===selected?.application_id);
  async function signOut() {
    setSigningOut(true);setError('');
    try { await onSignOut(); }
    catch { setError('Could not sign out. Please try again.');setSigningOut(false); }
  }
  async function save(event:FormEvent) {
    event.preventDefault();if (!selected||!draft) return;
    setSaving(true);setError('');setNotice('');
    const {data,error:saveError}=await supabase.rpc('save_cv_interpretation_correction',{p_interpretation:selected.id,p_data:draft});
    if (saveError||!data) setError(saveError?.message??'Your correction could not be saved.');
    else {
      const revisionNumber=(revisions.find(item=>item.interpretation_id===selected.id)?.revision_number??0)+1;
      setRevisions(current=>[{id:data,interpretation_id:selected.id,revision_number:revisionNumber,corrected_data:draft,created_at:new Date().toISOString()},...current]);
      setDraft(null);setNotice('Your corrected interpretation is saved. The original extraction remains available.');
    }
    setSaving(false);
  }
  function listSection(title:string,items:string[],empty:string) {
    return <section className="journey-panel evidence-profile-section" id={title.toLowerCase().replaceAll(' ','-')}>
      <div className="journey-panel-heading"><div><span className="careers-kicker">Candidate confirmed</span><h2>{title}</h2></div></div>
      {items.length?<ul className="evidence-profile-list">{items.map((item,index)=><li key={`${item}-${index}`}>{item}</li>)}</ul>:<p className="evidence-profile-empty">{empty}</p>}
    </section>;
  }
  return <div className="candidate-portal-content evidence-profile">
    <section className="journey-panel evidence-profile-overview" id="overview">
      <div className="evidence-profile-header"><div className="evidence-profile-identity"><div className="evidence-profile-avatar" aria-hidden="true">{name.split(' ').slice(0,2).map(part=>part[0]).join('').toUpperCase()}</div><div><span className="careers-kicker">Candidate evidence profile</span><h2>{name}</h2><p>{profile?.professionalTitle||'Add a professional title in your CV interpretation'}</p></div></div><button className="candidate-profile-signout" type="button" onClick={() => void signOut()} disabled={signingOut}>{signingOut?'Signing out…':'Sign out'}</button></div>
      <p className="evidence-profile-summary">{profile?.summary||'Your confirmed CV summary will appear here. You can correct it below.'}</p>
      <div className="candidate-detail-grid"><span><small>Email</small><strong>{journey.profile.email}</strong></span><span><small>Location</small><strong>{journey.profile.location||'Not provided'}</strong></span><span><small>Availability</small><strong>{journey.profile.availability||'Not provided'}</strong></span></div>
    </section>
    <nav className="evidence-profile-nav" aria-label="Profile sections"><a href="#overview">Overview</a><a href="#experience">Experience</a><a href="#education">Education</a><a href="#projects">Projects</a><a href="#skills-and-evidence">Skills & Evidence</a><a href="#cv-interpretation">CV Interpretation</a><a href="#ai-assistant">AI Assistant</a></nav>
    {error&&<p className="career-form-error" role="alert">{error}</p>}{notice&&<p className="smart-apply-note" role="status">{notice}</p>}
    {loading?<div className="candidate-empty-state" role="status">Loading your CV interpretation…</div>:<section className="journey-panel evidence-profile-section" id="cv-interpretation">
      <div className="journey-panel-heading"><div><span className="careers-kicker">What the system understood</span><h2>CV Interpretation</h2></div></div>
      {!selected?<div className="candidate-empty-state"><strong>No CV interpretation saved yet</strong><span>Older applications may not have a preview. When you next apply, review the CV preview before submission.</span><Link to="/careers">Browse jobs</Link></div>:<>
        <label className="evidence-profile-application-select">Application<select value={selected.id} onChange={event=>{setSelectedId(event.target.value);setDraft(null);setNotice('');}}>{interpretations.map(item=><option key={item.id} value={item.id}>{journey.applications.find(app=>app.id===item.application_id)?.vacancy_title??'Application'} · {new Date(item.created_at).toLocaleDateString()}</option>)}</select></label>
        <p className="candidate-safe-note">The original CV file and original AI extraction are preserved. Your corrections change the interpretation shown on this profile; HR still verifies evidence.</p>
        {original&&<details className="evidence-profile-original"><summary>Show original AI extraction</summary><p><strong>Summary:</strong> {original.summary||'Not detected'}</p><p><strong>Education:</strong> {original.education||'Not detected'}</p>{listFields.map(key=><p key={key}><strong>{key}:</strong> {original[key].join(', ')||'Not detected'}</p>)}</details>}
        {profile&&<div className="evidence-profile-current"><div><strong>Current interpretation</strong><small>{latest?`Correction ${latest.revision_number} saved ${new Date(latest.created_at).toLocaleDateString()}`:'Confirmed when applying'}</small></div><p>{profile.summary||'No summary yet.'}</p><div className="evidence-profile-interpreted"><span><small>Experience</small><strong>{profile.experience.length} item(s)</strong></span><span><small>Skills</small><strong>{profile.skills.join(', ')||'Not detected'}</strong></span><span><small>Projects</small><strong>{profile.projects.join(', ')||'Not detected'}</strong></span><span><small>Certifications</small><strong>{profile.certifications.join(', ')||'Not detected'}</strong></span><span><small>Links</small><strong>{[profile.githubUrl&&'GitHub',profile.linkedinUrl&&'LinkedIn',profile.portfolioUrl&&'Portfolio'].filter(Boolean).join(', ')||'Not detected'}</strong></span></div><button type="button" className="profile-action" onClick={()=>{setDraft({...profile});setNotice('');}}>Correct interpretation</button></div>}
        {draft&&<form className="evidence-profile-editor" onSubmit={event=>void save(event)}><h3>Correct what the system understood</h3><p>One item per line for experience, projects, and skills. Corrections are recorded as a new version.</p>
          {textFields.map(key=><label key={key}>{key.replace(/([A-Z])/g,' $1')}<input value={draft[key]} maxLength={key==='summary'||key==='education'?2000:500} onChange={event=>setDraft(current=>current?{...current,[key]:event.target.value}:current)} /></label>)}
          {listFields.map(key=><label key={key}>{key}<textarea rows={3} value={draft[key].join('\n')} onChange={event=>setDraft(current=>current?{...current,[key]:event.target.value.split('\n').map(item=>item.trim()).filter(Boolean)}:current)} /></label>)}
          <div className="evidence-profile-editor-actions"><button className="career-primary" disabled={saving}>{saving?'Saving…':'Save correction'}</button><button type="button" onClick={()=>setDraft(null)}>Cancel</button></div>
        </form>}
        <small className="evidence-profile-history">{revisions.filter(item=>item.interpretation_id===selected.id).length} later correction(s) kept in history.</small>
      </>}
    </section>}
    {listSection('Experience',profile?.experience??[],'No experience was confirmed from this CV yet.')}
    <section className="journey-panel evidence-profile-section" id="education"><div className="journey-panel-heading"><div><span className="careers-kicker">Candidate confirmed</span><h2>Education</h2></div></div><p>{profile?.education||journey.profile.education||'No education details confirmed yet.'}</p></section>
    {listSection('Projects',profile?.projects??[],'No projects were confirmed from this CV yet.')}
    <section className="journey-panel evidence-profile-section" id="skills-and-evidence"><div className="journey-panel-heading"><div><span className="careers-kicker">Claims and supporting material</span><h2>Skills & Evidence</h2></div><Link to="/candidate/evidence">View evidence</Link></div>
      {profile?.skills.length?<div className="evidence-profile-skills">{profile.skills.map((skill,index)=><span key={`${skill}-${index}`}>{skill}</span>)}</div>:<p className="evidence-profile-empty">No skills were confirmed from this CV yet.</p>}
      <p className="candidate-safe-note">These are candidate confirmed CV claims. A skill is verified only after HR reviews supporting evidence.</p>
      {application&&<Link className="profile-action" to={`/candidate/applications/${application.id}?tab=Evidence`}>Add evidence for this application →</Link>}
      <div className="evidence-profile-links">{(['githubUrl','portfolioUrl','linkedinUrl'] as const).map(key=>profile?.[key]&&isSafeLink(profile[key])?<a key={key} href={profile[key]} target="_blank" rel="noopener noreferrer">{key.replace('Url','')}</a>:null)}</div>
    </section>
    {application&&<div id="ai-assistant"><CandidateEvidenceAssistant key={application.id} applicationId={application.id}/></div>}
  </div>;
}
