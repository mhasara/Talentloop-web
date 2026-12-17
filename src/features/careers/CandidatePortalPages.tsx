import { Link } from 'react-router-dom';

import { CandidateAccessPage } from './CandidateFeatureShared';
import { CandidateEvidenceDashboard } from './CandidateEvidenceDashboard';
import type { CandidateJourney } from './careersApi';

function ApplicationCard({ item }: { item: CandidateJourney['applications'][number] }) {
  return <article className="candidate-application-card"><div className="candidate-card-heading"><div><span className="careers-kicker">{item.department}</span><h2>{item.vacancy_title}</h2><p>Applied {new Date(item.applied_at).toLocaleDateString()} · Updated {new Date(item.updated_at).toLocaleDateString()}</p></div><span className="journey-stage">{item.stage_label}</span></div><div className="candidate-card-grid"><span><small>Next action</small><strong>{item.next_step}</strong></span><span><small>Location</small><strong>{item.location}</strong></span></div><Link className="profile-action" to={`/candidate/applications/${item.id}`}>View application <span aria-hidden="true">→</span></Link></article>;
}

export function CandidateDashboardPage() {
  return <CandidateAccessPage title="Your application dashboard" description="See your application status, review what was understood, and take the next useful step.">{journey => <><p><Link className="profile-action" to="/candidate/offers">Review offers</Link></p><CandidateEvidenceDashboard journey={journey} /></>}</CandidateAccessPage>;
}

export function CandidateApplicationsPage() {
  return <CandidateAccessPage title="My applications" description="Review your application status, the evidence needed, and the next confirmed action.">{journey => <div className="candidate-portal-content"><div className="candidate-application-list">{journey.applications.length ? journey.applications.map(item => <ApplicationCard key={item.id} item={item} />) : <p>No applications yet. <Link to="/careers">Browse jobs</Link></p>}</div></div>}</CandidateAccessPage>;
}
