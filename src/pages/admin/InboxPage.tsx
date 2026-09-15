import { useEffect, useState } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { useAuth } from '../../components/auth/AuthContext';
import { supabase } from '../../lib/supabase';
import { adminAction,displayError } from '../../lib/admin-operations';
type Notice={id:string;title:string;body:string;read_at:string|null;created_at:string};
export function InboxPage(){
 const {user}=useAuth();const [rows,setRows]=useState<Notice[]>([]),[error,setError]=useState(''),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[page,setPage]=useState(0);
 useEffect(()=>{let ignore=false;void supabase.from('admin_notifications').select('id,title,body,read_at,created_at').eq('recipient_id',user?.id).order('created_at',{ascending:false}).order('id').range(page*20,page*20+19).then(({data,error:loadError})=>{if(!ignore){setRows(data??[]);setError(loadError?.message??'');}});return()=>{ignore=true;};},[user?.id,revision,page]);
 return <DashboardLayout><header className="workspace-header"><h1>Notifications</h1><p>Updates and tasks addressed to you.</p></header>{error&&<p role="alert" className="error-banner">{error}</p>}<section className="admin-card">{rows.length===0?<p>No notifications.</p>:rows.map(row=><article className="config-record" key={row.id}><h2>{row.title}</h2><p>{row.body}</p><small>{new Date(row.created_at).toLocaleString()}</small>{!row.read_at&&<button disabled={busy} onClick={async()=>{setBusy(true);try{await adminAction('read_notification',{id:row.id});setRevision(value=>value+1);}catch(cause){setError(displayError(cause));}finally{setBusy(false);}}}>Mark read</button>}</article>)}<div className="audit-pagination"><button disabled={page===0} onClick={()=>setPage(value=>value-1)}>Previous</button><span>Page {page+1}</span><button disabled={rows.length<20} onClick={()=>setPage(value=>value+1)}>Next</button><button onClick={()=>setRevision(value=>value+1)}>Refresh</button></div></section></DashboardLayout>;
}
