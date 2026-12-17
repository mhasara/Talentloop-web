import { validateOutput } from '../supabase/functions/evidence-ai/contract.ts';

const requirement = [{id:'11111111-1111-4111-8111-111111111111'}];
const source = new Set(['evidence-1']);
const draft = () => ({
  service:'REQUIREMENT_EVALUATION',summary:'Human review required',human_review_required:true,
  findings:[{requirement_id:requirement[0].id,status:'SUPPORTED',claim:'Used SQL',evidence:'SQL project',source_ids:['evidence-1'],uncertainty:'Depth unclear',minimum_action:'Ask for a project artifact'}],
  tasks:[],questions:[],limitations:[],
});
Deno.test('accepts cited, bounded evidence draft',()=>{
  if (!validateOutput(draft(),'REQUIREMENT_EVALUATION',requirement,source)) throw new Error('Valid draft rejected');
});
Deno.test('rejects fabricated sources and AI verification',()=>{
  const madeUp=draft(); madeUp.findings[0].source_ids=['invented'];
  if (validateOutput(madeUp,'REQUIREMENT_EVALUATION',requirement,source)) throw new Error('Invented source accepted');
  const verified=draft(); verified.findings[0].status='VERIFIED';
  if (validateOutput(verified,'REQUIREMENT_EVALUATION',requirement,source)) throw new Error('AI verification accepted');
});
Deno.test('rejects extra decision or ranking fields',()=>{
  const decision={...draft(),hire:true,rank:1};
  if (validateOutput(decision,'REQUIREMENT_EVALUATION',requirement,source)) throw new Error('Decision accepted');
});
