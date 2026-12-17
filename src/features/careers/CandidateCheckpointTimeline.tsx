import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';

type Checkpoint = { id: string; job_requirement_id: string; status: string; created_at: string; responded_at: string | null; resolved_at: string | null };
export function CandidateCheckpointTimeline({ applicationId }: { applicationId: string }) {
  const [items,setItems] = useState<Checkpoint[]>([]);
  const [names,setNames] = useState<Record<string,string>>({});
  const [error,setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error: readError } = await supabase.from('ai_decision_checkpoints')
        .select('id,job_requirement_id,status,created_at,responded_at,resolved_at').eq('application_id',applicationId).order('created_at',{ascending:false});
      if (!active) return;
      if (readError) { setError('Clarification activity is temporarily unavailable.'); return; }
      const rows = data ?? [];
      setItems(rows);
      if (rows.length) {
        const result = await supabase.from('job_requirements').select('id,requirement_text').in('id',rows.map(item=>item.job_requirement_id));
        if (!active) return;
        if (result.error) setError('Clarification details are temporarily unavailable.');
        else setNames(Object.fromEntries((result.data ?? []).map(item=>[item.id,item.requirement_text])));
      }
    }
    void load(); return () => { active = false; };
  }, [applicationId]);
  if (error) return <p role="alert">{error}</p>;
  if (!items.length) return null;
  return <div className="candidate-checkpoint-timeline"><h3>Clarification activity</h3>{items.map(item => <div key={item.id} className="candidate-checkpoint-events"><strong>{names[item.job_requirement_id] ?? 'Job requirement'}</strong><span>Clarification requested · {new Date(item.created_at).toLocaleDateString()}</span>{item.responded_at && <span>Clarification submitted · {new Date(item.responded_at).toLocaleDateString()}</span>}{item.resolved_at && <span>Checkpoint resolved · {new Date(item.resolved_at).toLocaleDateString()}</span>}<Link to={`/candidate/checkpoints/${item.id}`}>See checkpoint and evidence history</Link></div>)}</div>;
}
