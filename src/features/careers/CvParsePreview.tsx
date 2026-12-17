import type { ApplicationSuggestion } from './careersApi';
import { AvailabilitySelect } from './AvailabilitySelect';

export type CvCorrections = {
  firstName: string; lastName: string; phone: string; education: string;
  currentStatus: string; yearsExperience: string; availability: string;
  portfolioUrl: string; githubUrl: string; linkedinUrl: string;
  summary: string; experience: string[]; skills: string[]; projects: string[];
  certifications: string[]; technologies: string[]; achievements: string[];
};

const sections: { key: keyof Pick<CvCorrections,'experience'|'skills'|'projects'|'certifications'|'technologies'|'achievements'>; label: string }[] = [
  {key:'experience',label:'Experience'}, {key:'skills',label:'Skills'}, {key:'projects',label:'Projects'},
  {key:'certifications',label:'Certifications'}, {key:'technologies',label:'Technologies'}, {key:'achievements',label:'Achievements'},
];
const details: { key: keyof Pick<CvCorrections,'firstName'|'lastName'|'phone'|'education'|'currentStatus'|'yearsExperience'|'availability'|'portfolioUrl'|'githubUrl'|'linkedinUrl'>; label: string }[] = [
  {key:'firstName',label:'First name'}, {key:'lastName',label:'Last name'}, {key:'phone',label:'Phone'},
  {key:'education',label:'Education'}, {key:'currentStatus',label:'Current status'},
  {key:'yearsExperience',label:'Years of experience'}, {key:'availability',label:'Availability'},
  {key:'portfolioUrl',label:'Portfolio'}, {key:'githubUrl',label:'GitHub'}, {key:'linkedinUrl',label:'LinkedIn'},
];

export function CvParsePreview({draft,corrections,onChange,onConfirm,onDismiss}:{
  draft:ApplicationSuggestion; corrections:CvCorrections; onChange:(value:CvCorrections)=>void;
  onConfirm:()=>void; onDismiss:()=>void;
}) {
  return <section className="field-wide cv-parse-preview" aria-label="CV parse preview">
    <span className="careers-kicker">Verify what we understood</span>
    <h3>Here is what we understood from your CV</h3>
    <p>Check this interpretation before applying. Edit anything that is missing or wrong; your original PDF stays unchanged.</p>
    {draft.skillCoverage && <div className="cv-job-match" aria-label="Required skill coverage">
      <div className="cv-job-match-heading"><div><span className="careers-kicker">Job requirements</span><h4>{draft.jobContext?.title ?? 'Required skills'}</h4></div>{draft.skillCoverage.total > 0 && <strong>{draft.skillCoverage.percentage}%</strong>}</div>
      {draft.skillCoverage.total > 0 ? <><p>{draft.skillCoverage.mentioned} of {draft.skillCoverage.total} listed required skills are explicitly mentioned in the CV text.</p><progress max={draft.skillCoverage.total} value={draft.skillCoverage.mentioned} aria-label="Required skills mentioned in CV" /><ul className="cv-skill-list">{draft.skillCoverage.skills.map(skill=><li key={skill.name}><span>{skill.name}</span><span className={`cv-skill-status cv-skill-status-${skill.status.toLowerCase()}`}>{skill.status === 'MENTIONED' ? 'Mentioned in CV' : skill.status === 'REVIEW' ? 'Review manually' : 'Not found in CV text'}</span></li>)}</ul></> : <p>This job has no listed required skills to compare.</p>}
      <small>This is CV text coverage, not a hiring score or verified proof of skill. Different wording or PDF extraction may hide relevant experience. Add missing details in the application below.</small>
      {draft.jobContext && <details className="cv-job-details"><summary>Read job description and requirements</summary><p>{draft.jobContext.description}</p>{draft.jobContext.requirements.length > 0 && <ul>{draft.jobContext.requirements.map((requirement,index)=><li key={index}>{requirement}</li>)}</ul>}</details>}
    </div>}
    <h4 className="cv-edit-heading">Review and edit your CV details</h4>
    <div className="cv-preview-grid">
      {details.map(({key,label})=><label key={key}>{label}{key==='availability' ? <AvailabilitySelect value={corrections.availability} onChange={availability=>onChange({...corrections,availability})} /> : <input value={corrections[key]} maxLength={key==='education'?2000:500} onChange={event=>onChange({...corrections,[key]:event.target.value})} placeholder="Not detected" />}</label>)}
      <label className="field-wide">Professional summary<textarea rows={3} maxLength={1200} value={corrections.summary} onChange={event=>onChange({...corrections,summary:event.target.value})} placeholder="Not detected" /></label>
      {sections.map(({key,label})=><label className="field-wide" key={key}>{label}<textarea rows={Math.max(2,Math.min(5,corrections[key].length+1))} value={corrections[key].join('\n')} onChange={event=>onChange({...corrections,[key]:event.target.value.split('\n').map(item=>item.trim()).filter(Boolean)})} placeholder="One item per line" /><small>One item per line</small></label>)}
    </div>
    {draft.preview.potentialIssues.length>0 && <div className="cv-preview-issues"><strong>Possible parsing gaps</strong><ul>{draft.preview.potentialIssues.map((item,index)=><li key={index}>{item}</li>)}</ul></div>}
    {draft.evidence.length>0 && <details><summary>See exact CV excerpts used</summary><ul>{draft.evidence.map((item,index)=><li key={index}><strong>{item.field}:</strong> “{item.quote}”</li>)}</ul></details>}
    <div className="cv-preview-actions"><button type="button" className="career-primary" onClick={onConfirm}>Confirm and pre-fill application</button><button type="button" onClick={onDismiss}>Continue manually</button></div>
  </section>;
}
