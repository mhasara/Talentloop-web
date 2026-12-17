import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type UserRow = {user_id:string;email:string;full_name:string;account_role:string;account_status:string;created_at:string};
export function AdminUsersPage() {
  const [rows,setRows]=useState<UserRow[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[search,setSearch]=useState(''),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false);
  useEffect(()=>{void supabase.rpc('admin_user_directory').then(({data,error:loadError})=>{setRows((data??[]) as UserRow[]);setError(loadError?.message??'');setLoading(false);});},[revision]);
  async function changeCandidateAccess(item:UserRow) {
    setBusy(true);setError('');const {error:saveError}=await supabase.rpc('admin_set_candidate_access',{p_user:item.user_id,p_active:item.account_status!=='ACTIVE'});
    if(saveError)setError(saveError.message);else setRevision(value=>value+1);setBusy(false);
  }
  const filtered=rows.filter(item=>`${item.full_name} ${item.email} ${item.account_role}`.toLowerCase().includes(search.toLowerCase()));
  return <DashboardLayout><header className="workspace-header"><span className="eyebrow">Admin / Users</span><h1>Users</h1><p>Review candidate and staff accounts. Staff invitations and access changes are managed in Staff Accounts.</p></header>
    {error&&<p className="error-banner" role="alert">{error}</p>}
    <section className="admin-card"><div className="directory-toolbar"><h2>Account directory <span className="count-badge">{filtered.length}</span></h2><label>Search<input type="search" value={search} onChange={event=>setSearch(event.target.value)}/></label><Link to="/admin/hr-users">Manage staff accounts</Link></div>
      {loading?<p role="status">Loading accounts...</p>:filtered.length?<div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>{filtered.map(item=><tr key={item.user_id}><td>{item.full_name}</td><td>{item.email}</td><td>{item.account_role}</td><td>{item.account_status}</td><td>{new Date(item.created_at).toLocaleDateString()}</td><td>{item.account_role==='CANDIDATE'&&item.account_status!=='ANONYMIZED'&&<button type="button" disabled={busy} onClick={()=>void changeCandidateAccess(item)}>{item.account_status==='ACTIVE'?'Restrict':'Activate'}</button>}</td></tr>)}</tbody></table></div>:<p>No accounts match your search.</p>}
    </section>
  </DashboardLayout>;
}
