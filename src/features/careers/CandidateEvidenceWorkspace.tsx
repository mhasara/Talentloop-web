import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { CandidateAccessPage } from './CandidateFeatureShared';
import { CandidateResolutionPanel } from './CandidateResolutionPanel';
import { CandidateJobReality } from './CandidateJobReality';
import { CandidateEvidenceAssistant } from './CandidateEvidenceAssistant';
import { CandidateCheckpointTimeline } from './CandidateCheckpointTimeline';
import { CandidateGrowthReport } from './CandidateGrowthReport';
import './candidate-portal.css';

const tabs = ['Overview', 'Evidence', 'Requests', 'Challenges', 'Assessments', 'Job Reality', 'Activity'] as const;
type WorkspaceTab = typeof tabs[number];

export function CandidateEvidenceWorkspace() {
  const { applicationId = '' } = useParams(); const navigate = useNavigate(); const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => tabs.includes(searchParams.get('tab') as WorkspaceTab) ? searchParams.get('tab') as WorkspaceTab : 'Overview');
  return <CandidateAccessPage title="Understand your application" description="See what is known, what remains uncertain, and the actions available to you.">{journey => {
    const application = journey.applications.find(item => item.id === applicationId);
    if (!application) return <div className="candidate-access-panel"><h2>Application not found</h2><p>This application is not available to your account.</p><button className="career-primary" type="button" onClick={() => navigate('/candidate/applications')}>Back to applications</button></div>;
    const requirements = [...new Set([...application.requirements, ...application.required_skills])];
    const render = () => {
      if (activeTab === 'Overview') return <div className="candidate-tab-content"><section className="journey-panel"><div className="journey-panel-heading"><div><span className="careers-kicker">Current application</span><h2>{application.vacancy_title}</h2></div><span className="journey-stage">{application.stage_label}</span></div><div className="candidate-detail-grid"><span><small>Applied</small><strong>{new Date(application.applied_at).toLocaleDateString()}</strong></span><span><small>Job requirements</small><strong>{requirements.length}</strong></span><span><small>Next action</small><strong>{application.next_step}</strong></span></div></section><section className="journey-panel"><div className="journey-panel-heading"><div><span className="careers-kicker">Human review</span><h2>What happens next</h2></div></div><p className="candidate-safe-note">HR reviews evidence and makes every hiring decision. The system does not use a hidden candidate score.</p></section>{application.stage==='REJECTED'&&<CandidateGrowthReport applicationId={application.id}/>}</div>;
      if (activeTab === 'Evidence') return <CandidateResolutionPanel applicationId={application.id} kind="Evidence" />;
      if (activeTab === 'Requests' || activeTab === 'Challenges' || activeTab === 'Assessments') return <CandidateResolutionPanel applicationId={application.id} kind={activeTab} />;
      if (activeTab === 'Activity') { const activity=journey.timeline.filter(item=>item.application_id===application.id); return <section className="journey-panel"><div className="journey-panel-heading"><div><span className="careers-kicker">Activity</span><h2>Application history</h2></div></div><p className="candidate-safe-note">Why am I waiting? {application.next_step}</p>{activity.length ? activity.map(item => <div className="journey-timeline-item" key={`${item.label}-${item.occurred_at}`}><span className="timeline-dot" aria-hidden="true" /><div><strong>{item.label}</strong><small>{new Date(item.occurred_at).toLocaleDateString()}</small></div></div>) : <div className="candidate-empty-state">No stage changes recorded yet.</div>}<CandidateCheckpointTimeline applicationId={application.id}/></section>; }
      return <CandidateJobReality applicationId={application.id} />;
    };
    return <div className="candidate-portal-content"><div className="candidate-detail-header"><div><span className="careers-kicker">{application.department}</span><h2>{application.vacancy_title}</h2><p>Applied {new Date(application.applied_at).toLocaleDateString()}</p></div><span className="journey-stage">{application.stage_label}</span></div><nav className="workspace-tabs" aria-label="Application workspace tabs" role="tablist">{tabs.map(tab => <button type="button" role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? 'is-active' : ''} onClick={() => setActiveTab(tab)} key={tab}>{tab}</button>)}</nav>{render()}<CandidateEvidenceAssistant applicationId={application.id}/></div>;
  }}</CandidateAccessPage>;
}
