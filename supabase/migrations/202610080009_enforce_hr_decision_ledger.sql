-- Direct stage changes would bypass the evidence/uncertainty decision record.
revoke execute on function public.move_application(uuid,public.application_stage,text) from authenticated;

create function public.advance_hr_application(p_application uuid,p_stage text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare target public.application_stage;
begin
  if not public.can_review_application(p_application) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  if p_stage not in ('SCREENING','FINAL_REVIEW','HIRED')
    or length(btrim(coalesce(p_reason,''))) not between 20 and 2000 then
    raise exception 'Valid HR progression and reason required' using errcode='22023';
  end if;
  if p_stage='HIRED' and not exists(select 1 from public.hr_decision_ledger
    where application_id=p_application and decision='OFFER') then
    raise exception 'A recorded HR offer decision is required before hire' using errcode='22023';
  end if;
  target:=p_stage::public.application_stage;
  perform public.move_application(p_application,target,btrim(p_reason));
end $$;
revoke all on function public.advance_hr_application(uuid,text,text) from public,anon;
grant execute on function public.advance_hr_application(uuid,text,text) to authenticated;
