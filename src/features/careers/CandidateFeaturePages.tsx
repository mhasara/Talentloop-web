import { Link } from 'react-router-dom';
import { CandidateAccessPage } from './CandidateFeatureShared';
import { CandidateEvidenceProfile } from './CandidateEvidenceProfile';
import { CandidateEvidenceLibrary } from './CandidateEvidenceLibrary';
import { CandidateEvidencePassport } from './CandidateEvidencePassport';
import type { CandidateJourney } from './careersApi';

function ApplicationLinks({journey,tab}:{journey:CandidateJourney;tab:string}) {
  return <div className="candidate-portal-content"><section className="journey-panel"><h2>Your applications</h2><p>Select an application to review its {tab.toLowerCase()}.</p>
    {journey.applications.length?<div className="candidate-application-list">{journey.applications.map(item=><article className="candidate-application-card" key={item.id}><h3>{item.vacancy_title}</h3><p>{item.stage_label}</p><Link className="profile-action" to={`/candidate/applications/${item.id}?tab=${encodeURIComponent(tab)}`}>Open {tab.toLowerCase()}</Link></article>)}</div>:<p>No applications yet. <Link to="/careers">Browse jobs</Link></p>}
  </section></div>;
}

export function CandidateEvidencePage() {
  return <CandidateAccessPage title="Evidence" description="Manage reusable evidence and connect it to the requirements in each application.">{journey=><div className="candidate-portal-content"><CandidateEvidencePassport journey={journey}/><CandidateEvidenceLibrary journey={journey}/><ApplicationLinks journey={journey} tab="Evidence"/></div>}</CandidateAccessPage>;
}
export function CandidateEvidenceRequestsPage() {
  return <CandidateAccessPage title="Evidence requests" description="See what HR needs and respond inside the application.">{journey=><ApplicationLinks journey={journey} tab="Requests"/>}</CandidateAccessPage>;
}
export function CandidateChallengesPage() {
  return <CandidateAccessPage title="Challenges" description="Challenge an interpretation and add your explanation.">{journey=><ApplicationLinks journey={journey} tab="Challenges"/>}</CandidateAccessPage>;
}
export function CandidateAssessmentsPage() {
  return <CandidateAccessPage title="Assessments" description="Complete focused assessments assigned by HR.">{journey=><ApplicationLinks journey={journey} tab="Assessments"/>}</CandidateAccessPage>;
}
export function CandidateNotificationsPage() {
  return <CandidateAccessPage title="Notifications" description="Candidate-safe application updates.">{journey=><div className="candidate-portal-content"><section className="journey-panel"><h2>Recent updates</h2>{journey.timeline.length?journey.timeline.map(item=><div className="candidate-list-row" key={`${item.label}-${item.occurred_at}`}><strong>{item.label}</strong><small>{new Date(item.occurred_at).toLocaleString()}</small></div>):<p>No updates yet.</p>}</section></div>}</CandidateAccessPage>;
}
export function CandidateProfilePage() {
  return <CandidateAccessPage title="My evidence profile" description="See what your CV says, correct misunderstandings, and connect your capabilities to evidence.">{(journey, signOut)=><CandidateEvidenceProfile journey={journey} onSignOut={signOut}/>}</CandidateAccessPage>;
}
