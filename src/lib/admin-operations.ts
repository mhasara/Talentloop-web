import { supabase } from './supabase';
export async function adminAction(operation: string, data: Record<string,unknown>) {
 const result=await supabase.rpc('admin_action',{p_operation:operation,p_data:data});
 if(result.error) throw new Error(result.error.message);
 return result.data;
}
export async function adminOperation(body: Record<string,unknown> | FormData) {
 const {data,error}=await supabase.functions.invoke('admin-operations',{body});
 if(error) {
  try { const details=await error.context?.json(); if(details?.error) throw new Error(details.error); }
  catch(cause) { if(cause instanceof Error && cause.name==='Error') throw cause; }
  throw new Error(error.message);
 }
 return data;
}
export const displayError=(cause:unknown)=>cause instanceof Error ? cause.message : 'Operation failed. Please retry.';
