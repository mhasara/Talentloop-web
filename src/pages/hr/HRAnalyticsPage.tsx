import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';
import { HRProcessMetrics } from './HRProcessMetrics';
import './hr-evidence-workspace.css';

export function HRAnalyticsPage() {
  const [applications,setApplications]=useState<{stage:string}[]>([]); const [requests,setRequests]=useState<{status:string}[]>([]); const [challenges,setChallenges]=useState<{status:string}[]>([]); const [error,setError]=useState('');
  useEffect(()=>{void Promise.all([supabase.from('applications').select('stage').limit(1000),supabase.from('evidence_requests').select('status').limit(1000),supabase.from('candidate_challenges').select('status').limit(1000)]).then(([a,r,c])=>{setApplications(a.data??[]);setRequests(r.data??[]);setChallenges(c.data??[]);setError(a.error?.message??r.error?.message??c.error?.message??'');});},[]);
  const active=applications.filter(item=>!['HIRED','REJECTED','WITHDRAWN'].includes(item.stage)).length; const resolved=requests.filter(item=>item.status==='CLOSED').length;
  return <DashboardLayout><div className="hr-page-shell"><header className="hr-page-hero hr-analytics-hero"><div><span>INSIGHT / EVIDENCE RESOLUTION</span><h1>HR process signals</h1><p>Use operational evidence to improve the hiring process. These counts only include records in your HR scope.</p></div><div className="hr-queue-question"><small>REMEMBER</small><strong>Counts inform HR; they never decide for HR.</strong></div></header>{error&&<p className="hr-page-error" role="alert">{error}</p>}
    <section className="hr-analytics-metrics"><article><span>APPLICATIONS</span><strong>{applications.length}</strong><small>All visible applications</small></article><article><span>ACTIVE WORK</span><strong>{active}</strong><small>Not yet closed</small></article><article><span>OPEN REQUESTS</span><strong>{requests.filter(item=>item.status==='OPEN').length}</strong><small>Evidence still needed</small></article><article><span>RESOLVED REQUESTS</span><strong>{resolved}</strong><small>Closed with an outcome</small></article><article><span>OPEN CHALLENGES</span><strong>{challenges.filter(item=>item.status==='OPEN').length}</strong><small>Awaiting HR response</small></article></section>
    <HRProcessMetrics/><section className="hr-page-card hr-analytics-note"><span className="hr-page-kicker">INTERPRETATION</span><h2>Look for friction, then improve the evidence path.</h2><p>A high number of open requests can signal unclear job requirements or gaps in the application form. Review the job reality before increasing assessment or interview workload.</p><div><Link to="/hr/job-reality">Review job reality →</Link><Link to="/hr/evidence-requests">Open evidence requests →</Link></div></section>
  </div></DashboardLayout>;
}
