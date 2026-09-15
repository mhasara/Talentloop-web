import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type Counts={requests:number;vacancies:number;applications:number;interviews:number};
type RecentRequest={id:string;title:string;department:string;application_deadline:string;status:string};

export function HRDashboardPage(){
 const[counts,setCounts]=useState<Counts>({requests:0,vacancies:0,applications:0,interviews:0});const[requests,setRequests]=useState<RecentRequest[]>([]);const[error,setError]=useState('');
 useEffect(()=>{let active=true;async function load(){const[requestCount,vacancyCount,applicationCount,interviewCount,recent]=await Promise.all([
  supabase.from('hiring_requests').select('*',{count:'exact',head:true}).eq('status','PENDING_APPROVAL'),supabase.from('vacancies').select('*',{count:'exact',head:true}).eq('status','OPEN'),supabase.from('applications').select('*',{count:'exact',head:true}).in('stage',['APPLIED','SCREENING']),supabase.from('applications').select('*',{count:'exact',head:true}).eq('stage','INTERVIEW'),supabase.from('hiring_requests').select('id,title,department,application_deadline,status').order('created_at',{ascending:false}).limit(5)
 ]);if(!active)return;const failure=[requestCount,vacancyCount,applicationCount,interviewCount,recent].find(item=>item.error)?.error;if(failure)setError(failure.message);else{setCounts({requests:requestCount.count??0,vacancies:vacancyCount.count??0,applications:applicationCount.count??0,interviews:interviewCount.count??0});setRequests((recent.data??[])as RecentRequest[]);}}void load();return()=>{active=false};},[]);
 return <DashboardLayout><div className="hr-basic"><header className="workspace-header"><h1>HR Dashboard</h1><p>Manage hiring requests, vacancies and candidate applications.</p></header>{error&&<p className="error-banner">Dashboard information could not be loaded: {error}</p>}
 <section className="basic-stats"><Stat label="Pending Hiring Requests" value={counts.requests}/><Stat label="Open Vacancies" value={counts.vacancies}/><Stat label="New Applications" value={counts.applications}/><Stat label="Candidates in Interview" value={counts.interviews}/></section>
 <section className="basic-actions"><h2>Recruitment Actions</h2><div><Link to="/hr/hiring-requests">Create Hiring Request</Link><Link to="/hr/vacancies">Create Vacancy</Link><Link to="/hr/candidates">View Candidates</Link><Link to="/hr/candidate-match">Candidate Match AI</Link></div></section>
 <section className="basic-table"><div className="basic-section-title"><h2>Recent Hiring Requests</h2><Link to="/hr/hiring-requests">View all</Link></div><div className="table-scroll"><table><thead><tr><th>Role</th><th>Department</th><th>Deadline</th><th>Status</th></tr></thead><tbody>{requests.map(item=><tr key={item.id}><td>{item.title}</td><td>{item.department}</td><td>{item.application_deadline}</td><td><span className="basic-status">{item.status.replaceAll('_',' ')}</span></td></tr>)}</tbody></table></div>{requests.length===0&&<p className="basic-empty">No hiring requests have been created.</p>}</section>
 </div></DashboardLayout>;
}
function Stat({label,value}:{label:string;value:number}){return <article><span>{label}</span><strong>{value}</strong></article>}
