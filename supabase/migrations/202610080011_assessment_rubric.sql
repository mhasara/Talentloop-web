alter table public.assessments add column rubric text
  check(rubric is null or length(btrim(rubric)) between 20 and 4000);
alter table public.assessments add column expected_evidence text
  check(expected_evidence is null or length(btrim(expected_evidence)) between 20 and 4000);
alter table public.assessments add column estimated_minutes integer
  check(estimated_minutes between 10 and 240);

create function public.assign_candidate_assessment_v3(p_application uuid,p_requirement uuid,
  p_instructions text,p_reason text,p_rubric text,p_expected_evidence text,p_minutes integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if length(btrim(coalesce(p_rubric,''))) not between 20 and 4000
    or length(btrim(coalesce(p_expected_evidence,''))) not between 20 and 4000
    or p_minutes is null or p_minutes not between 10 and 240 then
    raise exception 'Focused assessment needs a rubric, expected evidence and duration' using errcode='22023';
  end if;
  result:=public.assign_candidate_assessment_v2(p_application,p_requirement,p_instructions,p_reason);
  update public.assessments set rubric=btrim(p_rubric),expected_evidence=btrim(p_expected_evidence),
    estimated_minutes=p_minutes where id=result;
  return result;
end $$;
revoke all on function public.assign_candidate_assessment_v3(uuid,uuid,text,text,text,text,integer) from public,anon;
grant execute on function public.assign_candidate_assessment_v3(uuid,uuid,text,text,text,text,integer) to authenticated;
revoke execute on function public.assign_candidate_assessment_v2(uuid,uuid,text,text,timestamptz) from authenticated;
