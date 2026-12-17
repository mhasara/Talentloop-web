import { useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';

type Answer={answer:string;sources:{id:string;kind:string;text:string}[]};
const examples=['What is my next action?','What evidence is still unclear?','Why do I have an assessment?'];

export function CandidateEvidenceAssistant({applicationId}:{applicationId:string}) {
  const [question,setQuestion]=useState('');
  const [answer,setAnswer]=useState<Answer|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function ask(event:FormEvent) {
    event.preventDefault();setBusy(true);setError('');setAnswer(null);
    const {data,error:callError}=await supabase.functions.invoke('candidate-evidence-assistant',{body:{applicationId,question:question.trim()}});
    if(callError||data?.error) setError(data?.error??'The assistant is unavailable. Please try again.');
    else if(typeof data?.answer==='string'&&Array.isArray(data?.sources)) setAnswer(data as Answer);
    else setError('The assistant returned an invalid answer.');
    setBusy(false);
  }
  return <section className="journey-panel candidate-assistant"><div className="journey-panel-heading"><div><span className="careers-kicker">07 / Evidence Assistant</span><h2>Ask Evidence Assistant</h2></div></div>
    <p>Answers use only your candidate-visible application records. HR makes all hiring decisions.</p>
    <div className="candidate-assistant-examples">{examples.map(example=><button key={example} type="button" onClick={()=>setQuestion(example)}>{example}</button>)}</div>
    <form onSubmit={event=>void ask(event)}><label htmlFor="candidate-assistant-question">Your question</label><div><input id="candidate-assistant-question" required minLength={4} maxLength={300} value={question} onChange={event=>setQuestion(event.target.value)} placeholder="Ask what is still unclear…"/><button className="career-primary" disabled={busy}>{busy?'Checking…':'Ask'}</button></div></form>
    {error&&<p className="career-form-error" role="alert">{error}</p>}
    {answer&&<div className="candidate-assistant-answer" role="status"><p>{answer.answer}</p><details><summary>Records used</summary><ul>{answer.sources.map(source=><li key={source.id}><strong>{source.kind.replaceAll('_',' ')}</strong>: {source.text}</li>)}</ul></details></div>}
  </section>;
}
