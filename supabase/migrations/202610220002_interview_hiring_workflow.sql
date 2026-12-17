-- Structured, round-aware interview reports and validated HR/offer workflow.
alter table public.interview_scheduling_requests add column round_number smallint not null default 1 check(round_number between 1 and 10);
alter table public.interviews add column round_number smallint not null default 1 check(round_number between 1 and 10);
-- Interviews are created by book_interview_slot after the booking row exists.
create function public.set_interview_round_from_schedule() returns trigger language plpgsql set search_path='' as $$
begin select r.round_number into new.round_number from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id where a.id=new.application_id and exists(select 1 from public.interview_scheduling_interviewers x where x.scheduling_request_id=r.id and x.interviewer_id=new.interviewer_id) order by r.created_at desc limit 1; new.round_number:=coalesce(new.round_number,1);return new;end $$;
create trigger interview_round_from_schedule before insert on public.interviews for each row execute function public.set_interview_round_from_schedule();
create or replace function public.interviewer_interview_context(p_interview uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if public.current_staff_role() is distinct from 'INTERVIEWER' then raise exception 'Interviewer access required' using errcode='42501'; end if;
 select jsonb_build_object('interview_id',i.id,'application_id',i.application_id,'round_number',i.round_number,'candidate_name',c.full_name,'job_title',v.title,'scheduled_at',i.scheduled_at,'duration_minutes',i.duration_minutes,'meeting_url',i.meeting_url,'status',i.status,
 'plan',(select jsonb_build_object('focus',p.focus,'limitations',p.limitations) from public.hr_interview_plans p where p.application_id=a.id and p.approved_at is not null order by p.approved_at desc limit 1),
 'requirements',(select coalesce(jsonb_agg(jsonb_build_object('id',jr.id,'text',jr.requirement_text) order by jr.importance desc,jr.created_at),'[]'::jsonb) from public.job_requirements jr where jr.vacancy_id=v.id and jr.is_active),
 'report',(select jsonb_build_object('attendance',r.attendance,'actual_started_at',r.actual_started_at,'actual_ended_at',r.actual_ended_at,'evaluations',r.evaluations,'strengths',r.strengths,'clarifications',r.clarifications,'recommendation',r.recommendation,'rationale',r.rationale,'follow_up',r.follow_up,'report_status',r.report_status) from public.interview_reports r where r.interview_id=i.id)) into result
 from public.interviews i join public.applications a on a.id=i.application_id join public.candidates c on c.id=a.candidate_id join public.vacancies v on v.id=a.vacancy_id where i.id=p_interview and i.interviewer_id=auth.uid();
 if result is null then raise exception 'Assigned interview not found' using errcode='42501'; end if;return result;
end $$;
revoke all on function public.interviewer_interview_context(uuid) from public,anon;grant execute on function public.interviewer_interview_context(uuid) to authenticated;

create table public.vacancy_hiring_workflows(
  vacancy_id uuid primary key references public.vacancies(id) on delete cascade,
  required_interview_rounds smallint not null default 1 check(required_interview_rounds between 1 and 10),
  offer_required boolean not null default true,
  pre_hire_checks_required boolean not null default false,
  required_approvals smallint not null default 1 check(required_approvals between 1 and 5),
  updated_by uuid not null references public.staff_profiles(user_id),updated_at timestamptz not null default now()
);
alter table public.vacancy_hiring_workflows enable row level security;
revoke all on public.vacancy_hiring_workflows from anon,authenticated;
grant select on public.vacancy_hiring_workflows to authenticated;
create policy "scoped HR reads hiring workflows" on public.vacancy_hiring_workflows for select to authenticated using(public.can_manage_vacancy(vacancy_id));
create function public.save_vacancy_hiring_workflow(p_vacancy uuid,p_rounds integer,p_offer_required boolean,p_checks_required boolean,p_approvals integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.can_manage_vacancy(p_vacancy) or p_rounds not between 1 and 10 or p_approvals<>1 then raise exception 'Scoped HR access required; this workflow currently supports one offer approval' using errcode='42501'; end if;
 insert into public.vacancy_hiring_workflows(vacancy_id,required_interview_rounds,offer_required,pre_hire_checks_required,required_approvals,updated_by)
 values(p_vacancy,p_rounds,p_offer_required,p_checks_required,p_approvals,auth.uid()) on conflict(vacancy_id) do update set required_interview_rounds=excluded.required_interview_rounds,offer_required=excluded.offer_required,pre_hire_checks_required=excluded.pre_hire_checks_required,required_approvals=excluded.required_approvals,updated_by=auth.uid(),updated_at=now();
 insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'USER','HIRING_WORKFLOW_CONFIGURED','vacancy',p_vacancy::text,jsonb_build_object('rounds',p_rounds,'offer_required',p_offer_required,'pre_hire_checks_required',p_checks_required,'approvals',p_approvals));
end $$;
revoke all on function public.save_vacancy_hiring_workflow(uuid,integer,boolean,boolean,integer) from public,anon;grant execute on function public.save_vacancy_hiring_workflow(uuid,integer,boolean,boolean,integer) to authenticated;

create function public.set_interview_scheduling_round(p_request uuid,p_round integer) returns void language plpgsql security definer set search_path='' as $$
declare vacancy uuid;required_rounds integer;
begin
 select a.vacancy_id into vacancy from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id where r.id=p_request;
 if vacancy is null or not public.can_manage_vacancy(vacancy) then raise exception 'Schedule outside HR scope' using errcode='42501'; end if;
 select required_interview_rounds into required_rounds from public.vacancy_hiring_workflows where vacancy_id=vacancy;
 if p_round not between 1 and coalesce(required_rounds,1) then raise exception 'Round is outside configured hiring workflow'; end if;
 update public.interview_scheduling_requests set round_number=p_round,updated_at=now() where id=p_request and status in('DRAFT','WAITING_INTERVIEWER_AVAILABILITY');
 if not found then raise exception 'Round cannot be changed after candidate invitation'; end if;
end $$;
revoke all on function public.set_interview_scheduling_round(uuid,integer) from public,anon;grant execute on function public.set_interview_scheduling_round(uuid,integer) to authenticated;

create table public.interview_reports(
  id uuid primary key default gen_random_uuid(),interview_id uuid not null unique references public.interviews(id) on delete cascade,
  application_id uuid not null references public.applications(id) on delete cascade,interviewer_id uuid not null references public.staff_profiles(user_id),
  round_number smallint not null check(round_number between 1 and 10),attendance text not null default 'SCHEDULED' check(attendance in('SCHEDULED','IN_PROGRESS','COMPLETED','CANDIDATE_NO_SHOW','INTERVIEWER_NO_SHOW','CANCELLED')),
  actual_started_at timestamptz,actual_ended_at timestamptz,evaluations jsonb not null default '[]'::jsonb check(jsonb_typeof(evaluations)='array' and jsonb_array_length(evaluations)<=30),
  strengths text not null default '' check(length(strengths)<=4000),clarifications text not null default '' check(length(clarifications)<=4000),
  recommendation text check(recommendation is null or recommendation in('STRONG_YES','YES','MIXED','NO','STRONG_NO','FOLLOW_UP')),
  rationale text not null default '' check(length(rationale)<=4000),follow_up text not null default '' check(length(follow_up)<=2000),
  report_status text not null default 'DRAFT' check(report_status in('DRAFT','SUBMITTED','HR_REVIEWED','RETURNED_FOR_CLARIFICATION')),
  submitted_at timestamptz,reviewed_at timestamptz,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  check(actual_ended_at is null or actual_started_at is null or actual_ended_at>=actual_started_at),
  check((report_status='SUBMITTED' and submitted_at is not null) or report_status<>'SUBMITTED')
);
create index interview_reports_application_round on public.interview_reports(application_id,round_number,updated_at desc);
alter table public.interview_reports enable row level security;
revoke all on public.interview_reports from anon,authenticated;
grant select on public.interview_reports to authenticated;
create policy "assigned interviewer or scoped HR reads reports" on public.interview_reports for select to authenticated using(
  interviewer_id=auth.uid() or public.can_review_application(application_id));

create table public.interview_report_reviews(
  id uuid primary key default gen_random_uuid(),report_id uuid not null references public.interview_reports(id) on delete cascade,
  application_id uuid not null references public.applications(id) on delete cascade,reviewed_by uuid not null references public.staff_profiles(user_id),
  action text not null check(action in('APPROVE_REPORT','RETURN_FOR_CLARIFICATION','NEXT_ROUND','FINAL_REVIEW','REJECT','START_OFFER_PREPARATION')),
  reason text not null check(length(btrim(reason)) between 10 and 3000),candidate_feedback text check(candidate_feedback is null or length(candidate_feedback)<=2000),
  created_at timestamptz not null default now()
);
create index interview_report_reviews_application on public.interview_report_reviews(application_id,created_at desc);
alter table public.interview_report_reviews enable row level security;
revoke all on public.interview_report_reviews from anon,authenticated;
grant select on public.interview_report_reviews to authenticated;
create policy "scoped HR reads report reviews" on public.interview_report_reviews for select to authenticated using(public.can_review_application(application_id));

create function public.save_interview_report(p_interview uuid,p_attendance text,p_started timestamptz,p_ended timestamptz,p_evaluations jsonb,p_strengths text,p_clarifications text,p_recommendation text,p_rationale text,p_follow_up text,p_submit boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare i public.interviews%rowtype; existing public.interview_reports%rowtype; result uuid; valid_count integer;
begin
 if public.current_staff_role() is distinct from 'INTERVIEWER' or jsonb_typeof(p_evaluations)<>'array' or jsonb_array_length(p_evaluations)>30
   or p_attendance not in('IN_PROGRESS','COMPLETED','CANDIDATE_NO_SHOW','INTERVIEWER_NO_SHOW','CANCELLED')
   or length(coalesce(p_strengths,''))>4000 or length(coalesce(p_clarifications,''))>4000 or length(coalesce(p_rationale,''))>4000 or length(coalesce(p_follow_up,''))>2000
   or (p_recommendation is not null and p_recommendation not in('STRONG_YES','YES','MIXED','NO','STRONG_NO','FOLLOW_UP')) then raise exception 'Invalid interview report' using errcode='22023'; end if;
 select * into i from public.interviews where id=p_interview and interviewer_id=auth.uid() for update;
 if i.id is null or i.status not in('SCHEDULED','COMPLETED') then raise exception 'Assigned active interview required' using errcode='42501'; end if;
 if exists(select 1 from jsonb_array_elements(p_evaluations) e where (e->>'rating') not in('NEEDS_DEVELOPMENT','PARTIALLY_MEETS','MEETS','EXCEEDS','NOT_ASSESSED') or length(coalesce(e->>'evidence',''))>3000 or length(coalesce(e->>'notes',''))>3000) then raise exception 'Invalid competency evaluation' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(p_evaluations) e where not exists(select 1 from public.job_requirements r join public.applications a on a.vacancy_id=r.vacancy_id where a.id=i.application_id and r.id=(e->>'requirement_id')::uuid)) then raise exception 'Evaluation requirement is outside this application' using errcode='42501'; end if;
 if p_submit then
   if p_attendance='IN_PROGRESS' then raise exception 'An in-progress interview report cannot be submitted' using errcode='22023'; end if;
   if p_attendance='COMPLETED' and (length(btrim(coalesce(p_strengths,'')))<5 or length(btrim(coalesce(p_rationale,'')))<10 or p_recommendation is null) then raise exception 'Complete the summary and recommendation before submitting' using errcode='22023'; end if;
   if p_attendance in('CANDIDATE_NO_SHOW','INTERVIEWER_NO_SHOW','CANCELLED') and length(btrim(coalesce(p_rationale,'')))<10 then raise exception 'Attendance outcome needs a short explanation' using errcode='22023'; end if;
 end if;
 select * into existing from public.interview_reports where interview_id=p_interview for update;
 if existing.report_status in('SUBMITTED','HR_REVIEWED') then raise exception 'Submitted reports cannot be edited; ask HR to return the report' using errcode='55000'; end if;
 if existing.id is null then
   insert into public.interview_reports(interview_id,application_id,interviewer_id,round_number,attendance,actual_started_at,actual_ended_at,evaluations,strengths,clarifications,recommendation,rationale,follow_up,report_status,submitted_at)
   values(i.id,i.application_id,auth.uid(),i.round_number,p_attendance,p_started,p_ended,p_evaluations,btrim(p_strengths),btrim(p_clarifications),p_recommendation,btrim(p_rationale),btrim(p_follow_up),case when p_submit then 'SUBMITTED' else 'DRAFT' end,case when p_submit then now() end) returning id into result;
 else
   update public.interview_reports set attendance=p_attendance,actual_started_at=p_started,actual_ended_at=p_ended,evaluations=p_evaluations,strengths=btrim(p_strengths),clarifications=btrim(p_clarifications),recommendation=p_recommendation,rationale=btrim(p_rationale),follow_up=btrim(p_follow_up),report_status=case when p_submit then 'SUBMITTED' else 'DRAFT' end,submitted_at=case when p_submit then now() end,updated_at=now() where id=existing.id returning id into result;
 end if;
 if p_submit then
   update public.interviews set status=case when p_attendance in('COMPLETED','CANDIDATE_NO_SHOW','INTERVIEWER_NO_SHOW','CANCELLED') then case when p_attendance='COMPLETED' then 'COMPLETED' else 'CANCELLED' end else status end,updated_at=now() where id=i.id;
   insert into public.application_events(application_id,event_type,payload) values(i.application_id,'INTERVIEW_REPORT_SUBMITTED',jsonb_build_object('round',i.round_number));
   insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'USER','INTERVIEW_REPORT_SUBMITTED','interview_report',result::text,jsonb_build_object('interview_id',i.id,'application_id',i.application_id,'round',i.round_number,'attendance',p_attendance));
 end if;
 return result;
end $$;
revoke all on function public.save_interview_report(uuid,text,timestamptz,timestamptz,jsonb,text,text,text,text,text,boolean) from public,anon;
grant execute on function public.save_interview_report(uuid,text,timestamptz,timestamptz,jsonb,text,text,text,text,text,boolean) to authenticated;

create function public.hr_interview_review_queue() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if public.current_staff_role() is distinct from 'HR_MANAGER' then raise exception 'HR access required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('report_id',rp.id,'interview_id',i.id,'application_id',rp.application_id,'round_number',rp.round_number,'job_title',v.title,'candidate_name',c.full_name,'scheduled_at',i.scheduled_at,'attendance',rp.attendance,'evaluations',rp.evaluations,'strengths',rp.strengths,'clarifications',rp.clarifications,'recommendation',rp.recommendation,'rationale',rp.rationale,'follow_up',rp.follow_up,'report_status',rp.report_status,'submitted_at',rp.submitted_at,'previous_rounds',(select coalesce(jsonb_agg(jsonb_build_object('round',old.round_number,'recommendation',old.recommendation,'attendance',old.attendance,'status',old.report_status) order by old.round_number),'[]'::jsonb) from public.interview_reports old where old.application_id=rp.application_id and old.round_number<rp.round_number and old.report_status in('SUBMITTED','HR_REVIEWED'))) order by rp.submitted_at)
   from public.interview_reports rp join public.interviews i on i.id=rp.interview_id join public.applications a on a.id=rp.application_id join public.vacancies v on v.id=a.vacancy_id join public.candidates c on c.id=a.candidate_id where rp.report_status in('SUBMITTED','RETURNED_FOR_CLARIFICATION') and public.can_review_application(rp.application_id)),'[]'::jsonb);
end $$;
revoke all on function public.hr_interview_review_queue() from public,anon; grant execute on function public.hr_interview_review_queue() to authenticated;

create function public.review_interview_report(p_report uuid,p_action text,p_reason text,p_candidate_feedback text default null) returns void
language plpgsql security definer set search_path='' as $$
declare rp public.interview_reports%rowtype; wf public.vacancy_hiring_workflows%rowtype; total_rounds integer; submitted_rounds integer;
begin
 if public.current_staff_role() is distinct from 'HR_MANAGER' or length(btrim(coalesce(p_reason,''))) not between 10 and 3000 or length(coalesce(p_candidate_feedback,''))>2000 then raise exception 'HR role and reason required' using errcode='42501'; end if;
 select * into rp from public.interview_reports where id=p_report for update;
 if rp.id is null or not public.can_review_application(rp.application_id) then raise exception 'Report outside HR scope' using errcode='42501'; end if;
 if rp.report_status not in('SUBMITTED','RETURNED_FOR_CLARIFICATION') then raise exception 'Report is not ready for review'; end if;
 if p_action not in('APPROVE_REPORT','RETURN_FOR_CLARIFICATION','NEXT_ROUND','FINAL_REVIEW','REJECT','START_OFFER_PREPARATION') then raise exception 'Unsupported HR action'; end if;
 insert into public.interview_report_reviews(report_id,application_id,reviewed_by,action,reason,candidate_feedback) values(rp.id,rp.application_id,auth.uid(),p_action,btrim(p_reason),nullif(btrim(coalesce(p_candidate_feedback,'')),''));
 update public.interview_reports set report_status=case when p_action='RETURN_FOR_CLARIFICATION' then 'RETURNED_FOR_CLARIFICATION' else 'HR_REVIEWED' end,reviewed_at=case when p_action<>'RETURN_FOR_CLARIFICATION' then now() else reviewed_at end,updated_at=now() where id=rp.id;
 select * into wf from public.vacancy_hiring_workflows where vacancy_id=(select vacancy_id from public.applications where id=rp.application_id);
 total_rounds:=coalesce(wf.required_interview_rounds,1);select count(distinct round_number) into submitted_rounds from public.interview_reports where application_id=rp.application_id and report_status='HR_REVIEWED' and attendance='COMPLETED';
 if p_action='NEXT_ROUND' and rp.round_number>=total_rounds then raise exception 'All configured rounds are complete; use final review'; end if;
 if p_action='FINAL_REVIEW' and submitted_rounds<total_rounds then raise exception 'Complete all configured interview rounds or configure a waiver before final review'; end if;
 if p_action='START_OFFER_PREPARATION' and submitted_rounds<total_rounds then raise exception 'Complete and review all configured interview rounds before offer preparation'; end if;
 if p_action='FINAL_REVIEW' then perform public.advance_hr_application(rp.application_id,'FINAL_REVIEW',btrim(p_reason));
 elsif p_action='REJECT' then perform public.record_hr_decision(rp.application_id,'REJECT',btrim(p_reason),'{}'::uuid[],'Interview review recorded by HR; supporting process evidence remains in the audit trail.');
 elsif p_action='START_OFFER_PREPARATION' then perform public.record_hr_decision(rp.application_id,'OFFER',btrim(p_reason),'{}'::uuid[],'Offer preparation authorized by HR; terms and approvals remain subject to policy.');
 end if;
 insert into public.application_events(application_id,event_type,payload) values(rp.application_id,case p_action when 'RETURN_FOR_CLARIFICATION' then 'INTERVIEW_REPORT_RETURNED' when 'NEXT_ROUND' then 'NEXT_INTERVIEW_ROUND_APPROVED' when 'FINAL_REVIEW' then 'APPLICATION_MOVED_TO_FINAL_REVIEW' when 'REJECT' then 'APPLICATION_CLOSED' when 'START_OFFER_PREPARATION' then 'OFFER_PREPARATION_STARTED' else 'INTERVIEW_REPORT_HR_REVIEWED' end,jsonb_build_object('candidate_feedback',case when p_action in('REJECT','FINAL_REVIEW','NEXT_ROUND') then p_candidate_feedback else null end));
 insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'USER','INTERVIEW_REPORT_HR_ACTION','interview_report',rp.id::text,jsonb_build_object('application_id',rp.application_id,'action',p_action,'reason',p_reason));
end $$;
revoke all on function public.review_interview_report(uuid,text,text,text) from public,anon;grant execute on function public.review_interview_report(uuid,text,text,text) to authenticated;

-- Existing offer rows are versioned. Sensitive terms are exposed to a candidate only after SENT.
create table public.offer_reviews(id uuid primary key default gen_random_uuid(),offer_id uuid not null references public.offers(id) on delete cascade,reviewed_by uuid not null references public.staff_profiles(user_id),action text not null check(action in('SUBMIT_APPROVAL','APPROVE','SEND','WITHDRAW')),reason text not null check(length(btrim(reason)) between 10 and 2000),created_at timestamptz not null default now());
alter table public.offer_reviews enable row level security;revoke all on public.offer_reviews from anon,authenticated;grant select on public.offer_reviews to authenticated;
create policy "scoped HR reads offer reviews" on public.offer_reviews for select to authenticated using(public.current_staff_role()='HR_MANAGER' and exists(select 1 from public.offers o where o.id=offer_id and public.can_review_application(o.application_id)));
alter table public.offers add column expires_at timestamptz;
alter table public.offers add column responded_at timestamptz;
alter table public.offers add column response_note text check(response_note is null or length(response_note)<=2000);

create function public.manage_offer(p_offer uuid,p_application uuid,p_action text,p_terms jsonb,p_reason text,p_expires timestamptz default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();o public.offers%rowtype;result uuid;
begin
 if public.current_staff_role() is distinct from 'HR_MANAGER' or not public.can_review_application(p_application) or length(btrim(coalesce(p_reason,''))) not between 10 and 2000 then raise exception 'Scoped HR access and rationale required' using errcode='42501'; end if;
 if p_action not in('CREATE_DRAFT','SUBMIT_APPROVAL','APPROVE','SEND','WITHDRAW') then raise exception 'Invalid offer action'; end if;
 if p_action='CREATE_DRAFT' then
   if jsonb_typeof(p_terms)<>'object' or p_terms='{}'::jsonb or p_expires is null or p_expires<=now() then raise exception 'Offer terms and future expiry required'; end if;
   if not exists(select 1 from public.applications where id=p_application and stage='OFFER') then raise exception 'HR must authorize offer preparation before creating an offer'; end if;
   if not exists(select 1 from public.hr_decision_ledger where application_id=p_application and decision='OFFER') then raise exception 'Record HR offer authorization before drafting an offer'; end if;
   insert into public.offers(application_id,version,status,terms,created_by,expires_at) select p_application,coalesce(max(version),0)+1,'DRAFT',p_terms,actor,p_expires from public.offers where application_id=p_application returning id into result;
   o.id:=result;
 else
   select * into o from public.offers where id=p_offer and application_id=p_application for update;
   if o.id is null then raise exception 'Offer not found' using errcode='42501'; end if;
   if p_action='SUBMIT_APPROVAL' and o.status='DRAFT' then update public.offers set status='PENDING_APPROVAL',updated_at=now() where id=o.id;
 elsif p_action='APPROVE' and o.status='PENDING_APPROVAL' and o.created_by<>actor then update public.offers set status='APPROVED',approved_by=actor,approval_rationale=btrim(p_reason),updated_at=now() where id=o.id;
   elsif p_action='SEND' and o.status='APPROVED' then update public.offers set status='SENT',updated_at=now() where id=o.id;
   elsif p_action='WITHDRAW' and o.status in('DRAFT','PENDING_APPROVAL','APPROVED','SENT') then update public.offers set status='WITHDRAWN',updated_at=now() where id=o.id;
   else raise exception 'Offer transition is not allowed'; end if; result:=o.id;
 end if;
 insert into public.offer_reviews(offer_id,reviewed_by,action,reason) values(result,actor,p_action,btrim(p_reason));
 insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(actor,'USER','OFFER_'||p_action,'offer',result::text,jsonb_build_object('application_id',p_application));
 insert into public.application_events(application_id,event_type,payload) values(p_application,case p_action when 'SEND' then 'OFFER_SENT' when 'APPROVE' then 'OFFER_APPROVED' else 'OFFER_UPDATED' end,'{}'::jsonb);
 return result;
end $$;
revoke all on function public.manage_offer(uuid,uuid,text,jsonb,text,timestamptz) from public,anon;grant execute on function public.manage_offer(uuid,uuid,text,jsonb,text,timestamptz) to authenticated;

create function public.candidate_offer_overview() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if public.current_actor_role() is distinct from 'CANDIDATE' then raise exception 'Candidate access required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'application_id',o.application_id,'version',o.version,'status',o.status,'terms',o.terms,'expires_at',o.expires_at,'created_at',o.created_at,'responded_at',o.responded_at,'job_title',v.title) order by o.created_at desc),'[]'::jsonb) into result from public.offers o join public.applications a on a.id=o.application_id join public.candidates c on c.id=a.candidate_id join public.vacancies v on v.id=a.vacancy_id where c.auth_user_id=auth.uid() and o.status in('SENT','ACCEPTED','DECLINED','WITHDRAWN');
 return result;
end $$;
create function public.respond_to_offer(p_offer uuid,p_response text,p_note text default null) returns void language plpgsql security definer set search_path='' as $$
declare o public.offers%rowtype;
begin
 if public.current_actor_role() is distinct from 'CANDIDATE' or p_response not in('ACCEPTED','DECLINED') or length(coalesce(p_note,''))>2000 then raise exception 'Candidate response required' using errcode='42501'; end if;
 select offers.* into o from public.offers join public.applications a on a.id=offers.application_id join public.candidates c on c.id=a.candidate_id where offers.id=p_offer and c.auth_user_id=auth.uid() for update of offers;
 if o.id is null or o.status<>'SENT' or (o.expires_at is not null and o.expires_at<=now()) then raise exception 'Offer is no longer open'; end if;
 update public.offers set status=p_response,responded_at=now(),response_note=nullif(btrim(coalesce(p_note,'')),''),updated_at=now() where id=o.id;
 insert into public.application_events(application_id,event_type,payload) values(o.application_id,case p_response when 'ACCEPTED' then 'OFFER_ACCEPTED' else 'OFFER_DECLINED' end,'{}'::jsonb);
 insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'CANDIDATE','OFFER_'||p_response,'offer',o.id::text,jsonb_build_object('application_id',o.application_id));
end $$;
revoke all on function public.candidate_offer_overview(),public.respond_to_offer(uuid,text,text) from public,anon;grant execute on function public.candidate_offer_overview(),public.respond_to_offer(uuid,text,text) to authenticated;

-- A hiring finalization gate; no employee account is provisioned here.
create function public.finalize_hiring(p_application uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare app public.applications%rowtype;wf public.vacancy_hiring_workflows%rowtype; rounds integer;completed integer;
begin
 if public.current_staff_role() is distinct from 'HR_MANAGER' or not public.can_review_application(p_application) or length(btrim(coalesce(p_reason,''))) not between 20 and 2000 then raise exception 'Scoped HR access and hiring rationale required' using errcode='42501'; end if;
 select * into app from public.applications where id=p_application for update;select * into wf from public.vacancy_hiring_workflows where vacancy_id=app.vacancy_id;
 if not exists(select 1 from public.hr_decision_ledger where application_id=app.id and decision='OFFER') then raise exception 'Authorized hiring decision is required'; end if;
 rounds:=coalesce(wf.required_interview_rounds,1);select count(distinct round_number) into completed from public.interview_reports where application_id=app.id and report_status='HR_REVIEWED' and attendance='COMPLETED';
 if completed<rounds then raise exception 'All required interview rounds must be HR reviewed'; end if;
 if coalesce(wf.offer_required,true) and not exists(select 1 from public.offers where application_id=app.id and status='ACCEPTED') then raise exception 'An accepted offer is required'; end if;
 if coalesce(wf.pre_hire_checks_required,false) then raise exception 'Required pre-hire checks are not implemented; hiring cannot be finalized'; end if;
 if exists(select 1 from public.decision_readiness_checks where application_id=app.id and status='BLOCKED' and resolved_at is null) then raise exception 'An unresolved blocked readiness check remains'; end if;
 if app.stage='HIRED' then raise exception 'Application is already finalized as hired'; end if;
 perform public.move_application(app.id,'HIRED'::public.application_stage,btrim(p_reason));
 insert into public.application_events(application_id,event_type,payload) values(app.id,'HIRING_COMPLETED','{}'::jsonb);
 insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'USER','HIRING_FINALIZED','application',app.id::text,jsonb_build_object('reason',p_reason));
end $$;
revoke all on function public.finalize_hiring(uuid,text) from public,anon;grant execute on function public.finalize_hiring(uuid,text) to authenticated;
notify pgrst,'reload schema';
