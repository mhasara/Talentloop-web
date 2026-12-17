import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { useAuth } from '../../components/auth/AuthContext';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';
import './hr-command-center.css';

type Snapshot = {
  activeApplications: number;
  openChallenges: number;
  pendingCheckpoints: number;
  openJobs: number;
  readyForReview:number;
  evidenceToReview:number;
  assessmentsToReview:number;
  recentChanges:{application_id:string;candidate:string;capability:string;status:string;occurred_at:string}[];
  readyApplications:{application_id:string;candidate:string;job:string;stage:string}[];
};

const emptySnapshot: Snapshot = { activeApplications: 0, openChallenges: 0, pendingCheckpoints: 0, openJobs: 0,readyForReview:0,evidenceToReview:0,assessmentsToReview:0,recentChanges:[],readyApplications:[] };
const activeStages = ['APPLIED', 'SCREENING', 'SHORTLISTED', 'INTERVIEW', 'FINAL_REVIEW', 'OFFER'];
const titleCase = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, character => character.toUpperCase());

function ArrowIcon({ diagonal = false }: { diagonal?: boolean }) {
  return diagonal
    ? <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4.5 15.5 15 5M6.5 5H15v8.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
    : <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 10h12m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function HRCommandCenterPage() {
  const { profile } = useAuth();
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [active, challenges, checkpoints, assessments, jobs, control] = await Promise.all([
      supabase.from('applications').select('id', { count: 'exact', head: true }).in('stage', activeStages),
      supabase.from('candidate_challenges').select('id', { count: 'exact', head: true }).eq('status', 'OPEN'),
      supabase.from('ai_decision_checkpoints').select('id', { count: 'exact', head: true }).eq('status', 'UNDER_REVIEW'),
      supabase.from('assessments').select('id', { count: 'exact', head: true }).eq('status', 'SUBMITTED'),
      supabase.from('vacancies').select('id', { count: 'exact', head: true }).eq('status', 'OPEN'),
      supabase.rpc('hr_evidence_control_summary'),
    ]);
    const failure = active.error ?? challenges.error ?? checkpoints.error ?? assessments.error ?? jobs.error ?? control.error;
    if (failure) setError(failure.message);
    else {
      setError('');
      setSnapshot({
        activeApplications: active.count ?? 0,
        openChallenges: challenges.count ?? 0,
        pendingCheckpoints: checkpoints.count ?? 0,
        openJobs: jobs.count ?? 0,
        readyForReview:Number(control.data?.ready_for_review??0),
        evidenceToReview:Number(control.data?.evidence_to_review??0),
        assessmentsToReview:assessments.count??0,
        recentChanges:control.data?.recent_changes??[],
        readyApplications:control.data?.ready_applications??[],
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  const firstName = profile?.full_name.trim().split(/\s+/)[0] || 'HR';
  const date = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());

  return <DashboardLayout>
    <div className="hr-home">
      <div className="hr-home-topline"><span><span className="hr-home-live-dot" /> HR WORKSPACE <span className="hr-home-divider">/</span> OVERVIEW</span><time>{date}</time></div>

      <section className="hr-home-hero" aria-labelledby="hr-home-title">
        <div className="hr-home-hero-copy">
          <span className="hr-home-hero-kicker">GOOD TO SEE YOU, {firstName.toUpperCase()}</span>
          <h1 id="hr-home-title">Make the next decision<br /><em>with evidence.</em></h1>
          <p>Start with the job requirement. See what supports it, what remains uncertain, and the smallest action that resolves it.</p>
          <div className="hr-home-hero-actions">
            <Link className="hr-home-hero-primary" to="/hr/work">Review priority work <ArrowIcon /></Link>
            <Link className="hr-home-hero-secondary" to="/hr/jobs">Manage jobs <ArrowIcon diagonal /></Link>
          </div>
        </div>
        <div className="hr-home-hero-art" aria-hidden="true">
          <div className="hr-home-art-orbit orbit-one" /><div className="hr-home-art-orbit orbit-two" />
          <div className="hr-home-art-card art-card-back"><span>01 / JOB REQUIREMENT</span><i /><i /></div>
          <div className="hr-home-art-card art-card-front"><span>02 / EVIDENCE</span><b><i /> SUPPORTING SIGNAL</b><i /><i /><i /></div>
          <div className="hr-home-art-disc"><span>?</span></div>
        </div>
      </section>

      {error && <div className="hr-home-error" role="alert"><strong>Dashboard data is unavailable.</strong><span>{error.includes('schema cache') || error.includes('Could not find the function') ? 'The HR summary migration needs to be applied to Supabase.' : error}</span><button type="button" onClick={() => void load()}>Try again</button></div>}

      <section className="hr-home-metrics" aria-label="Live HR activity">
        <Link to="/hr/jobs" className="hr-home-metric"><span>OPEN JOBS</span><strong>{loading || error ? '—' : snapshot.openJobs}</strong><small>Review job reality <ArrowIcon diagonal /></small></Link>
        <Link to="/hr/work" className="hr-home-metric"><span>ACTIVE APPLICATIONS</span><strong>{loading || error ? '—' : snapshot.activeApplications}</strong><small>In the hiring process <ArrowIcon diagonal /></small></Link>
        <Link to="/hr/work" className="hr-home-metric"><span>NEED ATTENTION</span><strong>{loading || error ? '—' : snapshot.evidenceToReview+snapshot.openChallenges+snapshot.pendingCheckpoints}</strong><small>{loading || error ? 'Candidate clarifications' : `${snapshot.pendingCheckpoints} candidate clarifications pending`} <ArrowIcon diagonal /></small></Link>
        <Link to="/hr/work" className="hr-home-metric"><span>READY FOR REVIEW</span><strong>{loading || error ? '—' : snapshot.readyForReview}</strong><small>Human review queue <ArrowIcon diagonal /></small></Link>
      </section>

      <section className="hr-home-panel hr-home-attention" aria-labelledby="hr-attention-title">
        <header className="hr-home-panel-header"><div><span className="hr-home-section-label">ACTION FIRST</span><h2 id="hr-attention-title">What needs your attention?</h2><p>Open the work queue to review source evidence and choose the next HR action.</p></div><Link to="/hr/work">Open work queue <ArrowIcon /></Link></header>
        <div className="hr-home-attention-grid">
          <Link to="/hr/evidence-requests"><strong>{snapshot.pendingCheckpoints}</strong><span>Candidate clarifications submitted</span><ArrowIcon /></Link>
          <Link to="/hr/assessments"><strong>{snapshot.assessmentsToReview}</strong><span>Assessments to review</span><ArrowIcon /></Link>
          <Link to="/hr/challenges"><strong>{snapshot.openChallenges}</strong><span>Candidate challenges to review</span><ArrowIcon /></Link>
          <Link to="/hr/decisions"><strong>{snapshot.readyForReview}</strong><span>Applications for human decision review</span><ArrowIcon /></Link>
        </div>
      </section>
      <div className="hr-home-content-grid">
        <section className="hr-home-panel" aria-labelledby="hr-changes-title"><header className="hr-home-panel-header"><div><span className="hr-home-section-label">EVIDENCE ACTIVITY</span><h2 id="hr-changes-title">Recent evidence changes</h2></div></header>
          {loading ? <p className="hr-home-empty" role="status">Loading evidence changes…</p> : snapshot.recentChanges.length ? <div className="hr-home-application-list">{snapshot.recentChanges.map((item,index)=><Link className="hr-home-application" key={`${item.application_id}-${index}`} to={`/hr/applications/${item.application_id}?tab=Evidence`}><span className="hr-home-application-main"><strong>{item.candidate}: {item.capability}</strong><small>{titleCase(item.status)} · {new Date(item.occurred_at).toLocaleDateString()}</small></span><ArrowIcon /></Link>)}</div> : <p className="hr-home-empty">No evidence changes in your HR scope.</p>}
        </section>
        <section className="hr-home-panel" aria-labelledby="hr-ready-title"><header className="hr-home-panel-header"><div><span className="hr-home-section-label">HUMAN DECISION</span><h2 id="hr-ready-title">Ready for decision review</h2><p>A final readiness check runs in each Decision tab.</p></div></header>
          {loading ? <p className="hr-home-empty" role="status">Loading applications…</p> : snapshot.readyApplications.length ? <div className="hr-home-application-list">{snapshot.readyApplications.map(item=><Link className="hr-home-application" key={item.application_id} to={`/hr/applications/${item.application_id}?tab=Decision`}><span className="hr-home-application-main"><strong>{item.candidate}</strong><small>{item.job} · {titleCase(item.stage)}</small></span><ArrowIcon /></Link>)}</div> : <p className="hr-home-empty">No applications are awaiting final review.</p>}
        </section>
      </div>    </div>
  </DashboardLayout>;
}

