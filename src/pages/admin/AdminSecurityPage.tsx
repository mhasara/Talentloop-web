import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type Account = {account_role:string;account_status:string};
export function AdminSecurityPage() {
  const [accounts,setAccounts]=useState<Account[]>([]),[error,setError]=useState('');
  useEffect(()=>{void supabase.rpc('admin_user_directory').then(({data,error:loadError})=>{setAccounts((data??[]) as Account[]);setError(loadError?.message??'');});},[]);
  const count=(role:string)=>accounts.filter(item=>item.account_role===role&&item.account_status==='ACTIVE').length;
  return <DashboardLayout><header className="workspace-header"><span className="eyebrow">Admin / Security</span><h1>Security</h1><p>Access is enforced by Supabase Auth, scoped database policies, and audited server actions.</p></header>
    {error&&<p className="error-banner" role="alert">{error}</p>}
    <div className="hr-evidence-metrics"><span><small>Active candidates</small><strong>{count('CANDIDATE')}</strong></span><span><small>Active HR</small><strong>{count('HR')}</strong></span><span><small>Active admins</small><strong>{count('ADMIN')}</strong></span><span><small>Suspended or restricted</small><strong>{accounts.filter(item=>!['ACTIVE'].includes(item.account_status)).length}</strong></span></div>
    <section className="admin-card"><h2>Role boundaries</h2><div className="table-scroll"><table><thead><tr><th>Action</th><th>Candidate</th><th>HR</th><th>Admin</th></tr></thead><tbody>
      <tr><th>Own applications and evidence</th><td>Own only</td><td>Assigned jobs</td><td>—</td></tr><tr><th>Review evidence and decisions</th><td>—</td><td>Assigned jobs</td><td>—</td></tr><tr><th>Manage HR accounts</th><td>—</td><td>—</td><td>Allowed</td></tr><tr><th>Inspect audit logs</th><td>—</td><td>—</td><td>Allowed</td></tr>
    </tbody></table></div><p><Link to="/admin/hr-users">Manage HR access</Link> · <Link to="/admin/audit-logs">Inspect audits</Link></p></section>
  </DashboardLayout>;
}
