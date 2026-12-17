import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

type EvidenceItem={requirement_id:string;requirement:string;status:string;evidence_strength?:string;uncertainty?:string|null};
type Suggestion={requirement_id:string;requirement:string;action:string};
type SummaryRow={requirement_id:string;text:string};
type Summary={demonstrated:SummaryRow[];less_evidenced:SummaryRow[];next_steps:SummaryRow[]};
type Report={id:string;demonstrated:EvidenceItem[];less_evidenced:EvidenceItem[];development_suggestions:Suggestion[];candidate_visible_feedback:string|null;ai_summary:Summary|null};
type DevelopmentAction={requirement_id:string;status:string};
const actionText:Record<string,string>={ADD_PROJECT:'Add a relevant project',ADD_GITHUB:'Share a relevant repository',UPLOAD_DOCUMENT:'Add a supporting document',WRITE_EXPLANATION:'Write a detailed explanation',COMPLETE_ASSESSMENT:'Complete a focused assessment',RESOLVE_IN_INTERVIEW:'Discuss this in an interview'};

export function CandidateGrowthReport({applicationId}:{applicationId:string}) {
  const [report,setReport]=useState<Report|null>(null);
  const [actions,setActions]=useState<DevelopmentAction[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState('');
  const [summary,setSummary]=useState<Summary|null>(null);
  const [explaining,setExplaining]=useState(false);
  useEffect(()=>{let active=true;async function load(){
    const {data,error:reportError}=await supabase.from('candidate_growth_reports').select('id,demonstrated,less_evidenced,development_suggestions,candidate_visible_feedback,ai_summary').eq('application_id',applicationId).maybeSingle();
    if(!active)return;
    if(reportError){setError('Growth report could not be loaded.');setLoading(false);return;}
    setReport(data as Report|null);setSummary((data as Report|null)?.ai_summary??null);
    if(data){const result=await supabase.from('candidate_growth_actions').select('requirement_id,status').eq('report_id',data.id);if(active){if(result.error)setError('Development actions could not be loaded.');else setActions((result.data??[]) as DevelopmentAction[]);}}
    if(active)setLoading(false);
  }void load();return()=>{active=false;};},[applicationId]);
  async function saveAction(item:Suggestion,status:string) {
    if(!report)return;setBusy(item.requirement_id);setError('');
    const {error:saveError}=await supabase.rpc('save_candidate_growth_action',{p_report:report.id,p_requirement:item.requirement_id,p_title:actionText[item.action]??`Strengthen evidence for ${item.requirement}`,p_status:status});
    if(saveError)setError(saveError.message);else setActions(current=>[{requirement_id:item.requirement_id,status},...current.filter(action=>action.requirement_id!==item.requirement_id)]);
    setBusy('');
  }
  async function explain(){
    setExplaining(true);setError('');
    const {data,error:callError}=await supabase.functions.invoke('generate-candidate-growth-report',{body:{applicationId}});
    if(callError||data?.error)setError(data?.error??'Growth explanation is unavailable.');
    else if(data?.summary)setSummary(data.summary as Summary);
    else setError('Growth explanation was invalid.');
    setExplaining(false);
  }
  return <section className="journey-panel candidate-growth-report"><div className="journey-panel-heading"><div><span className="careers-kicker">For your next opportunity</span><h2>Growth Report</h2></div></div>
    {loading?<p role="status">Preparing your evidence summary…</p>:error&&!report?<p role="alert">{error}</p>:!report?<p>Your evidence summary is not available yet.</p>:<>
      {error&&<p role="alert">{error}</p>}
      <p className="candidate-safe-note">This report summarizes recorded evidence states. It does not infer or disclose private reasons for an HR decision.</p>
      <h3>What you demonstrated</h3>{report.demonstrated.length?<ul>{report.demonstrated.map(item=><li key={item.requirement_id}><strong>{item.requirement}</strong> — {item.status.toLowerCase()} evidence{item.evidence_strength?` (${item.evidence_strength.toLowerCase()} strength)`:''}</li>)}</ul>:<p>No final supported or verified requirement state was recorded.</p>}
      <h3>Areas that remained less evidenced</h3>{report.less_evidenced.length?<ul>{report.less_evidenced.map(item=><li key={item.requirement_id}><strong>{item.requirement}</strong> — {item.status.toLowerCase()}{item.uncertainty?`: ${item.uncertainty}`:''}</li>)}</ul>:<p>No unresolved evaluation was recorded.</p>}
      <h3>How to strengthen future applications</h3>{report.development_suggestions.length?<div className="requirement-list">{report.development_suggestions.map(item=>{const current=actions.find(action=>action.requirement_id===item.requirement_id);return <div className="candidate-resolution-row" key={item.requirement_id}><strong>{item.requirement}</strong><p>{actionText[item.action]??'Add relevant evidence'}</p><label>Development action status<select value={current?.status??'NOT_STARTED'} disabled={busy===item.requirement_id} onChange={event=>void saveAction(item,event.target.value)}><option value="NOT_STARTED">Not started</option><option value="IN_PROGRESS">In progress</option><option value="EVIDENCE_ADDED">Evidence added</option></select></label></div>;})}</div>:<p>No specific evidence action was recorded.</p>}
      {report.candidate_visible_feedback&&<><h3>HR feedback</h3><p>{report.candidate_visible_feedback}</p></>}
      {(report.demonstrated.length+report.less_evidenced.length+report.development_suggestions.length)>0&&<div className="candidate-empty-state"><strong>AI evidence explanation</strong><span>Groq can restate this report using only the recorded candidate-visible evidence states. It cannot provide a private reason for the decision.</span>{!summary&&<button type="button" disabled={explaining} onClick={()=>void explain()}>{explaining?'Preparing…':'Explain my report'}</button>}{summary&&(['demonstrated','less_evidenced','next_steps'] as const).map(section=><div key={section}><strong>{section.replaceAll('_',' ')}</strong><ul>{summary[section].map(row=><li key={row.requirement_id}>{row.text}</li>)}</ul></div>)}</div>}
    </>}
  </section>;
}
