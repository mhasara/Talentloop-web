import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import type { CandidateJourney } from './careersApi';

type Requirement={id:string;vacancy_id:string;requirement_text:string};
type Evaluation={application_id:string;job_requirement_id:string;status:string;evidence_strength:string;recommended_action:string;updated_at:string;analysis_version:number};
type Evidence={application_id:string;requirement_id:string|null;evidence_text:string|null;document_id:string|null;status:string;created_at:string};
type LibraryLink={application_id:string;requirement_id:string;library_id:string};
type LibraryItem={id:string;title:string;verification_state:string};
type Data={requirements:Requirement[];evaluations:Evaluation[];evidence:Evidence[];links:LibraryLink[];library:LibraryItem[];vacancyByApplication:Map<string,string>};
const empty:Data={requirements:[],evaluations:[],evidence:[],links:[],library:[],vacancyByApplication:new Map()};
const actionText:Record<string,string>={NO_ACTION:'No action required',ADD_PROJECT:'Add a relevant project',ADD_GITHUB:'Add a repository',UPLOAD_DOCUMENT:'Upload a document',WRITE_EXPLANATION:'Write an explanation',COMPLETE_ASSESSMENT:'Complete a focused assessment',REVIEW_WITH_HR:'Await HR review',RESOLVE_IN_INTERVIEW:'Prepare to discuss this in an interview'};

export function CandidateEvidencePassport({journey}:{journey:CandidateJourney}) {
  const [data,setData]=useState<Data>(empty);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const applicationIds=journey.applications.map(item=>item.id).join(',');
  useEffect(()=>{let active=true;async function load(){
    const ids=applicationIds.split(',').filter(Boolean);if(!ids.length){if(active)setLoading(false);return;}
    const apps=await supabase.from('applications').select('id,vacancy_id').in('id',ids);
    if(!active)return;if(apps.error){setError('Evidence Passport is unavailable.');setLoading(false);return;}
    const vacancyIds=[...new Set((apps.data??[]).map(item=>item.vacancy_id))];
    const [requirements,evaluations,evidence,links]=await Promise.all([
      supabase.from('job_requirements').select('id,vacancy_id,requirement_text').in('vacancy_id',vacancyIds).eq('is_active',true),
      supabase.from('requirement_evaluations').select('application_id,job_requirement_id,status,evidence_strength,recommended_action,updated_at,analysis_version').in('application_id',ids).order('analysis_version',{ascending:false}),
      supabase.from('candidate_evidence').select('application_id,requirement_id,evidence_text,document_id,status,created_at').in('application_id',ids),
      supabase.from('candidate_evidence_library_links').select('application_id,requirement_id,library_id').in('application_id',ids),
    ]);
    if(!active)return;
    if(requirements.error||evaluations.error||evidence.error||links.error){setError('Evidence Passport is unavailable.');setLoading(false);return;}
    const libraryIds=[...new Set((links.data??[]).map(item=>item.library_id))];
    const library=libraryIds.length?await supabase.from('candidate_evidence_library').select('id,title,verification_state').in('id',libraryIds):{data:[],error:null};
    if(!active)return;
    if(library.error)setError('Linked library evidence is unavailable.');
    else setData({requirements:(requirements.data??[]) as Requirement[],evaluations:(evaluations.data??[]) as Evaluation[],evidence:(evidence.data??[]) as Evidence[],links:(links.data??[]) as LibraryLink[],library:(library.data??[]) as LibraryItem[],vacancyByApplication:new Map((apps.data??[]).map(item=>[item.id,item.vacancy_id]))});
    setLoading(false);
  }void load();return()=>{active=false;};},[applicationIds]);
  const latest=new Map<string,Evaluation>();
  for(const item of data.evaluations){const key=`${item.application_id}:${item.job_requirement_id}`;if(!latest.has(key))latest.set(key,item);}
  const cards=data.requirements.map(requirement=>{
    const applications=journey.applications.filter(app=>data.vacancyByApplication.get(app.id)===requirement.vacancy_id);
    const evaluations=applications.map(app=>latest.get(`${app.id}:${requirement.id}`)).filter((item):item is Evaluation=>!!item);
    const current=evaluations.sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at))[0];
    const submitted=data.evidence.filter(item=>item.requirement_id===requirement.id&&applications.some(app=>app.id===item.application_id));
    const linked=data.links.filter(item=>item.requirement_id===requirement.id&&applications.some(app=>app.id===item.application_id));
    const verified=submitted.find(item=>item.status==='VERIFIED');
    const verifiedLibrary=linked.map(link=>data.library.find(item=>item.id===link.library_id)).find(item=>item?.verification_state==='VERIFIED');
    const strongest=verified?.evidence_text|| (verified?.document_id?'HR-verified private document':null)||verifiedLibrary?.title||submitted[0]?.evidence_text||(linked.length?'Linked library evidence':null);
    const updated=[current?.updated_at,...submitted.map(item=>item.created_at)].filter((item):item is string=>!!item).sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
    return {requirement,applications,current,submitted,linked,strongest,updated};
  });
  return <section className="journey-panel candidate-passport"><div className="journey-panel-heading"><div><span className="careers-kicker">Evidence Passport</span><h2>Capabilities and evidence states</h2></div></div><p>Each state reflects the latest evaluation for that job requirement. A linked item is not verified until HR reviews it.</p>
    {loading?<p role="status">Loading Evidence Passport…</p>:error?<p role="alert">{error}</p>:cards.length?<div className="requirement-list">{cards.map(card=><article className="requirement-card" key={card.requirement.id}><div className="requirement-heading"><div><span className="careers-kicker">Capability</span><h3>{card.requirement.requirement_text}</h3></div><span className={`evidence-badge evidence-${(card.current?.status??'UNKNOWN').toLowerCase()}`}>{card.current?.status??'UNKNOWN'}</span></div><div className="candidate-evidence-card-detail"><span><small>Evidence strength</small><strong>{card.current?.evidence_strength??'Not assessed'}</strong></span><span><small>Linked evidence</small><strong>{card.submitted.length+card.linked.length} item(s)</strong></span><span><small>Applications using it</small><strong>{card.applications.length}</strong></span><span><small>Last updated</small><strong>{card.updated?new Date(card.updated).toLocaleDateString():'Not evaluated'}</strong></span></div><p><strong>Strongest available evidence:</strong> {card.strongest??'No evidence recorded yet.'}</p><p><strong>Next action:</strong> {actionText[card.current?.recommended_action??'WRITE_EXPLANATION']??'Review this requirement with HR.'}</p>{card.applications[0]&&<Link to={`/candidate/applications/${card.applications[0].id}?tab=Evidence`}>Review in application</Link>}</article>)}</div>:<p>No job requirements are available yet. Your confirmed library items remain accessible below.</p>}
  </section>;
}
