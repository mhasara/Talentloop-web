import { useEffect, useState, type FormEvent } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type SettingRow = {id:string;name:string;description:string;settings:Record<string,unknown>;version:number};
const initial={organization_name:'Recruitment System',timezone:'Asia/Colombo',support_email:'',date_format:'en-GB',decision_readiness_override_allowed:false};
export function AdminSettingsPage() {
  const [row,setRow]=useState<SettingRow|null>(null),[form,setForm]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{void supabase.from('admin_configuration').select('id,name,description,settings,version').eq('kind','system').eq('archived',false).limit(1).maybeSingle().then(({data,error:loadError})=>{
    if (loadError) setError(loadError.message);else if (data) {setRow(data as SettingRow);setForm({...initial,...data.settings} as typeof initial);}
  });},[]);
  async function save(event:FormEvent) {
    event.preventDefault();setBusy(true);setError('');setNotice('');
    const {error:saveError}=await supabase.rpc('save_admin_configuration',{p_kind:'system',p_name:row?.name??'System settings',p_description:row?.description??'Organization display preferences',p_settings:form,p_id:row?.id??null,p_version:row?.version??null,p_archived:false});
    if (saveError) setError(saveError.message);else {setNotice('Settings saved with an audit record.');if(row)setRow({...row,version:row.version+1});}
    setBusy(false);
  }
  return <DashboardLayout><header className="workspace-header"><span className="eyebrow">Admin / Settings</span><h1>Settings</h1><p>Manage organization display preferences. Authentication and access rules remain server enforced.</p></header>
    {error&&<p className="error-banner" role="alert">{error}</p>}{notice&&<p className="success-banner" role="status">{notice}</p>}
    <form className="admin-card hr-decision-form" onSubmit={event=>void save(event)}>
      <label>Organization name<input required minLength={2} maxLength={120} value={form.organization_name} onChange={event=>setForm({...form,organization_name:event.target.value})}/></label>
      <label>Time zone<select value={form.timezone} onChange={event=>setForm({...form,timezone:event.target.value})}>{['Asia/Colombo','UTC','Asia/Kolkata','Europe/London','America/New_York','Asia/Singapore'].map(item=><option key={item}>{item}</option>)}</select></label>
      <label>Support email<input required type="email" maxLength={254} value={form.support_email} onChange={event=>setForm({...form,support_email:event.target.value})}/></label>
      <label>Date format<select value={form.date_format} onChange={event=>setForm({...form,date_format:event.target.value})}><option value="en-GB">Day / month / year</option><option value="en-US">Month / day / year</option></select></label>
      <label><input type="checkbox" checked={form.decision_readiness_override_allowed} onChange={event=>setForm({...form,decision_readiness_override_allowed:event.target.checked})}/> Permit HR to record an OFFER or REJECT decision when readiness needs review, with an audited reason.</label>
      <button className="primary-button" disabled={busy}>{busy?'Saving...':'Save settings'}</button>
    </form>
  </DashboardLayout>;
}
