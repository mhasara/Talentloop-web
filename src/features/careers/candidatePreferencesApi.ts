import { supabase } from '../../lib/supabase';

export type Preferences = { career_direction:string; preferred_technologies:string; work_arrangement:string; preferred_responsibilities:string; support_preferences:string };
export const emptyPreferences:Preferences = { career_direction:'', preferred_technologies:'', work_arrangement:'', preferred_responsibilities:'', support_preferences:'' };

export async function loadCandidatePreferences():Promise<Preferences> {
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in to see preferences.');
  const {data:candidate,error:candidateError}=await supabase.from('candidates').select('id').eq('auth_user_id',user.id).maybeSingle();
  if (candidateError || !candidate) throw new Error('Candidate profile is unavailable.');
  const {data,error}=await supabase.from('candidate_preferences').select('career_direction,preferred_technologies,work_arrangement,preferred_responsibilities,support_preferences').eq('candidate_id',candidate.id).maybeSingle();
  if (error) throw new Error('Preferences could not be loaded.');
  return data as Preferences ?? emptyPreferences;
}
