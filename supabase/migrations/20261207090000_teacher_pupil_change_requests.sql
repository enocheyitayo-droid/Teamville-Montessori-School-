begin;
create table public.teamville_pupil_change_requests(
 id uuid primary key default gen_random_uuid(),
 pupil_id uuid not null references public.teamville_pupils(id),
 class_name text not null,
 action text not null check(action in ('rename','remove')),
 old_name text not null,
 proposed_name text,
 reason text not null check(char_length(reason) between 3 and 1000),
 state text not null default 'pending' check(state in ('pending','approved','returned')),
 review_note text,
 proposed_by uuid not null references public.teamville_members(user_id),
 reviewed_by uuid references public.teamville_members(user_id),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 check((action='rename' and proposed_name is not null and char_length(proposed_name) between 2 and 160) or (action='remove' and proposed_name is null))
);
create index teamville_pupil_change_pending on public.teamville_pupil_change_requests(created_at desc) where state='pending';
alter table public.teamville_pupil_change_requests enable row level security;
revoke all on public.teamville_pupil_change_requests from public,anon,authenticated;
grant select on public.teamville_pupil_change_requests to authenticated;
grant all on public.teamville_pupil_change_requests to service_role;
create policy teamville_pupil_change_read on public.teamville_pupil_change_requests for select to authenticated using(public.teamville_role()='admin' or proposed_by=auth.uid());

create function public.teamville_request_pupil_change(p_pupil uuid,p_action text,p_name text,p_reason text) returns uuid language plpgsql security definer set search_path='' as $$
declare p public.teamville_pupils;r uuid;begin
 if public.teamville_role() is distinct from 'teacher' then raise exception 'Teacher account required';end if;
 select * into p from public.teamville_pupils where id=p_pupil and enrolment_status='active' for share;
 if p.id is null or p.current_class is null or not coalesce(public.teamville_can_teach(p.current_class),false) then raise exception 'Assigned active pupil required';end if;
 if p_action not in ('rename','remove') or char_length(trim(coalesce(p_reason,''))) not between 3 and 1000 then raise exception 'Valid request and reason required';end if;
 if exists(select 1 from public.teamville_pupil_change_requests where pupil_id=p.id and state='pending') then raise exception 'A pupil change request is already pending';end if;
 if p_action='rename' and (char_length(trim(coalesce(p_name,''))) not between 2 and 160 or lower(trim(p_name))=lower(trim(p.name))) then raise exception 'Enter a different valid name';end if;
 insert into public.teamville_pupil_change_requests(pupil_id,class_name,action,old_name,proposed_name,reason,proposed_by)
 values(p.id,p.current_class,p_action,p.name,case when p_action='rename' then trim(p_name) else null end,trim(p_reason),auth.uid()) returning id into r;
 insert into public.teamville_operation_audit(actor,action,record_id,detail) values(auth.uid(),'pupil.change_requested',r,jsonb_build_object('pupil_id',p.id,'request',p_action,'class',p.current_class));return r;
end;$$;

create function public.teamville_review_pupil_change(p_request uuid,p_approve boolean,p_note text,p_checked boolean) returns void language plpgsql security definer set search_path='' as $$
declare r public.teamville_pupil_change_requests;p public.teamville_pupils;begin
 if public.teamville_role() is distinct from 'admin' then raise exception 'Administrator required';end if;
 select * into r from public.teamville_pupil_change_requests where id=p_request for update;
 if r.id is null or r.state<>'pending' then raise exception 'Pending request required';end if;
 if p_approve and p_checked is distinct from true then raise exception 'Review confirmation required';end if;
 if not p_approve and char_length(trim(coalesce(p_note,'')))<3 then raise exception 'Return reason required';end if;
 select * into p from public.teamville_pupils where id=r.pupil_id for update;
 if p.id is null or p.name is distinct from r.old_name then raise exception 'Pupil record changed; review the request again';end if;
 if p_approve then
  if r.action='rename' then update public.teamville_pupils set name=r.proposed_name where id=p.id;
  else update public.teamville_pupils set enrolment_status='leaver',current_class=null,current_session=null,progression_state='completed' where id=p.id;end if;
  update public.teamville_pupil_change_requests set state='approved',review_note=nullif(trim(p_note),''),reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;
 else update public.teamville_pupil_change_requests set state='returned',review_note=trim(p_note),reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;end if;
 insert into public.teamville_operation_audit(actor,action,record_id,detail) values(auth.uid(),case when p_approve then 'pupil.change_approved' else 'pupil.change_returned' end,r.id,jsonb_build_object('pupil_id',p.id,'change',r.action,'note',p_note));
end;$$;
revoke all on function public.teamville_request_pupil_change(uuid,text,text,text) from public,anon;
revoke all on function public.teamville_review_pupil_change(uuid,boolean,text,boolean) from public,anon;
grant execute on function public.teamville_request_pupil_change(uuid,text,text,text) to authenticated;
grant execute on function public.teamville_review_pupil_change(uuid,boolean,text,boolean) to authenticated;

-- Keep the administrator dashboard from downloading every bill and payment row.
create function public.teamville_overview_finance_summary() returns table(collected bigint,outstanding bigint,bill_count bigint) language plpgsql stable security definer set search_path='' as $$
begin
 if public.teamville_role() is distinct from 'admin' then raise exception 'Administrator required';end if;
 return query
 select coalesce((select sum(p.amount_kobo)::bigint from public.teamville_fee_payments p where p.voided_at is null),0),
        coalesce((select sum(case when b.voided_at is not null then 0 else b.amount_kobo-coalesce(p.paid,0) end)::bigint from public.teamville_fee_bills b left join lateral(select sum(x.amount_kobo)::bigint paid from public.teamville_fee_payments x where x.bill_id=b.id and x.voided_at is null) p on true),0),
        (select count(*)::bigint from public.teamville_fee_bills);
end;$$;
revoke all on function public.teamville_overview_finance_summary() from public,anon;
grant execute on function public.teamville_overview_finance_summary() to authenticated;
commit;
