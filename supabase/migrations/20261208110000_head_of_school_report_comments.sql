begin;

create function public.teamville_review_term_cycle_with_hos_comments(
 p_cycle uuid,
 p_publish boolean,
 p_note text,
 p_head_comments jsonb
) returns uuid language plpgsql security definer set search_path='' as $$
declare run uuid;
begin
 if not public.teamville_is_hos() then raise exception 'Head of School required'; end if;
 if not p_publish then raise exception 'Head of School comment is only saved when publishing'; end if;
 if jsonb_typeof(p_head_comments) is distinct from 'object' then raise exception 'Choose a comment for every pupil'; end if;

 run=public.teamville_review_term_cycle(p_cycle,p_publish,p_note);
 if run is not null then
  if exists(select 1 from public.teamville_report_snapshots report where report.run_id=run
    and (not (p_head_comments ? report.pupil_id::text)
      or p_head_comments->>report.pupil_id::text not in ('hard_working','impressive','excellent_effort','commendable')))
    or exists(select 1 from jsonb_object_keys(p_head_comments) as entry(pupil_id) where not exists(
      select 1 from public.teamville_report_snapshots report where report.run_id=run and report.pupil_id::text=entry.pupil_id)) then
   raise exception 'Choose an approved Head of School comment for every complete report';
  end if;
  update public.teamville_report_snapshots as report
  set payload=report.payload||jsonb_build_object('hos_comment',case p_head_comments->>report.pupil_id::text
   when 'hard_working' then 'A hard-working student: '||pupil.name||'.'
   when 'impressive' then 'An impressive result. Keep shining like a star, '||pupil.name||'.'
   when 'excellent_effort' then 'Excellent effort, '||pupil.name||'. Keep aiming high.'
   when 'commendable' then 'A commendable performance, '||pupil.name||'. Continue to do your best.'
  end)
  from public.teamville_pupils as pupil
  where report.run_id=run and report.pupil_id=pupil.id;
 end if;
 return run;
end;
$$;

revoke all on function public.teamville_review_term_cycle_with_hos_comments(uuid,boolean,text,jsonb) from public,anon;
grant execute on function public.teamville_review_term_cycle_with_hos_comments(uuid,boolean,text,jsonb) to authenticated;

commit;
