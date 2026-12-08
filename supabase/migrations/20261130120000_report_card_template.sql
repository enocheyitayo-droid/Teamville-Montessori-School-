-- Report card template (CA1+CA2+CA3 /10 each = /30, Exam /70), ratings, head comment, report settings.
-- Additive: existing tables, published snapshots and other classes' data are untouched.

-- 1. CA parts on marks, sheet format, optional pupil gender.
alter table public.teamville_term_marks
  add column if not exists ca1 numeric check (ca1 between 0 and 10),
  add column if not exists ca2 numeric check (ca2 between 0 and 10),
  add column if not exists ca3 numeric check (ca3 between 0 and 10);
alter table public.teamville_term_cycles
  add column if not exists format text not null default 'ca3' check (format in ('legacy','ca3'));
-- Midterm sheets were fixed at /40; the new template's midterm (CA1+CA2+CA3) is /30. Re-added below per format.
alter table public.teamville_term_cycles drop constraint if exists midterm_is_ca40;
alter table public.teamville_pupils
  add column if not exists gender text check (gender in ('Male','Female'));

-- 2. Report settings entered by the administrator (head of school's name, term dates).
create table if not exists public.teamville_report_settings(
  session text not null,
  term integer not null check (term between 1 and 3),
  head_name text check (char_length(head_name) <= 120),
  term_end date,
  next_term date,
  updated_by uuid references public.teamville_members(user_id),
  updated_at timestamptz not null default now(),
  primary key (session, term)
);
alter table public.teamville_report_settings enable row level security;
drop policy if exists report_settings_read on public.teamville_report_settings;
create policy report_settings_read on public.teamville_report_settings for select to authenticated using (public.teamville_role() is not null);
revoke all on public.teamville_report_settings from anon;
grant select on public.teamville_report_settings to authenticated;

create or replace function public.teamville_save_report_settings(p_session text, p_term integer, p_head_name text, p_term_end date, p_next_term date)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if public.teamville_role() is distinct from 'admin' then raise exception 'Administrator required'; end if;
  if p_term not between 1 and 3 or char_length(coalesce(p_head_name,'')) > 120 then raise exception 'Invalid report settings'; end if;
  insert into public.teamville_report_settings(session,term,head_name,term_end,next_term,updated_by,updated_at)
  values(p_session,p_term,nullif(trim(p_head_name),''),p_term_end,p_next_term,auth.uid(),now())
  on conflict(session,term) do update set head_name=excluded.head_name,term_end=excluded.term_end,next_term=excluded.next_term,updated_by=excluded.updated_by,updated_at=now();
  insert into public.teamville_operation_audit(actor,action,detail) values(auth.uid(),'reports.settings_saved',jsonb_build_object('session',p_session,'term',p_term));
end $$;

-- 3. Teachers enter CA1, CA2 and CA3 on the midterm sheet; their sum (/30) is the midterm score,
--    which the existing teamville_ca_link trigger copies to the final sheet as CA.
create or replace function public.teamville_save_ca_parts(p_cycle uuid, p_rows jsonb)
returns void language plpgsql security definer set search_path to '' as $$
declare c public.teamville_term_cycles; r jsonb; pid uuid; s text; v numeric[]; val text; total numeric;
begin
  select * into c from public.teamville_term_cycles where id=p_cycle for update;
  if c.id is null or not coalesce(public.teamville_can_teach(c.class_name),false) then raise exception 'Class access required'; end if;
  if c.kind<>'midterm' or c.format<>'ca3' then raise exception 'CA1 to CA3 are entered on the midterm sheet'; end if;
  if c.state not in ('draft','returned') then raise exception 'Submitted results are locked'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 2000 then raise exception 'Invalid score rows'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    pid=(r->>'id')::uuid; s=trim(r->>'subject');
    if s is null or not (s=any(c.subjects)) or not exists(select 1 from public.teamville_pupils where id=pid and current_class=c.class_name and current_session=c.session and enrolment_status='active') then
      raise exception 'Pupil or subject not in this class'; end if;
    v=array[null,null,null]::numeric[];
    for i in 1..3 loop
      val=coalesce(r->>('ca'||i),'');
      if val<>'' then
        if val !~ '^[0-9]+([.][0-9]{1,2})?$' or val::numeric>10 then raise exception 'CA marks are out of 10'; end if;
        v[i]=val::numeric;
      end if;
    end loop;
    total=case when v[1] is not null and v[2] is not null and v[3] is not null then v[1]+v[2]+v[3] end;
    insert into public.teamville_term_marks(cycle_id,pupil_id,subject,ca1,ca2,ca3,midterm,recorded_by)
    values(c.id,pid,s,v[1],v[2],v[3],total,auth.uid())
    on conflict(cycle_id,pupil_id,subject) do update set ca1=excluded.ca1,ca2=excluded.ca2,ca3=excluded.ca3,midterm=excluded.midterm,recorded_by=auth.uid(),updated_at=now();
  end loop;
  update public.teamville_term_cycles set state='draft',updated_at=now() where id=c.id;
  insert into public.teamville_operation_audit(actor,action,record_id,detail) values(auth.uid(),'results.marks_saved',c.id,jsonb_build_object('rows',jsonb_array_length(p_rows),'component','ca1-ca3'));
end $$;

-- 4. Teacher feedback: comment, the eleven affective/psychomotor ratings (1-5) and the earlier habits.
--    Saves merge into the record, so ratings, comments and the head's comment never overwrite each other.
create or replace function public.teamville_save_report_feedback(p_cycle uuid, p_pupil uuid, p_feedback jsonb)
returns void language plpgsql security definer set search_path to '' as $$
declare cycle public.teamville_term_cycles; field text; value text;
  traits text[] := array['Attentiveness','Honesty','Neatness','Politeness','Punctuality','Self-control','Handling of tools','Drawing and painting','Handwriting','Speech fluency','Sports and games'];
  habits text[] := array['Punctuality','Class participation','Conduct','Homework'];
begin
  select * into cycle from public.teamville_term_cycles where id=p_cycle for update;
  if cycle.id is null or not coalesce(public.teamville_can_teach(cycle.class_name),false) or cycle.state not in ('draft','returned') then raise exception 'Editable class sheet required'; end if;
  if not exists(select 1 from public.teamville_pupils where id=p_pupil and current_class=cycle.class_name and current_session=cycle.session and enrolment_status='active') then raise exception 'Pupil not in class'; end if;
  if jsonb_typeof(p_feedback) is distinct from 'object' then raise exception 'Invalid feedback'; end if;
  for field,value in select * from jsonb_each_text(p_feedback) loop
    if value is null or jsonb_typeof(p_feedback->field)<>'string' then raise exception 'Invalid feedback'; end if;
    if field='comment' then
      if char_length(value)>500 then raise exception 'Invalid feedback'; end if;
    elsif field=any(traits) and value in ('','1','2','3','4','5') then null;
    elsif field=any(habits) and value in ('','Very good','Good','Needs support') then null;
    else raise exception 'Invalid feedback'; end if;
  end loop;
  insert into public.teamville_report_feedback values(p_cycle,p_pupil,p_feedback)
  on conflict (cycle_id,pupil_id) do update set feedback=public.teamville_report_feedback.feedback||excluded.feedback;
end $$;

create or replace function public.teamville_save_class_ratings(p_cycle uuid, p_trait text, p_rows jsonb)
returns void language plpgsql security definer set search_path to '' as $$
declare r jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 200 then raise exception 'Invalid ratings'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    perform public.teamville_save_report_feedback(p_cycle,(r->>'id')::uuid,jsonb_build_object(p_trait,coalesce(r->>'value','')));
  end loop;
end $$;

create or replace function public.teamville_save_head_comment(p_cycle uuid, p_pupil uuid, p_comment text)
returns void language plpgsql security definer set search_path to '' as $$
declare cycle public.teamville_term_cycles;
begin
  if public.teamville_role() is distinct from 'admin' then raise exception 'Administrator required'; end if;
  select * into cycle from public.teamville_term_cycles where id=p_cycle for update;
  if cycle.id is null or cycle.state='published' then raise exception 'Return published results before changing comments'; end if;
  if char_length(coalesce(p_comment,''))>500 then raise exception 'Comment too long'; end if;
  if not exists(select 1 from public.teamville_pupils where id=p_pupil and current_class=cycle.class_name and current_session=cycle.session and enrolment_status='active') then raise exception 'Pupil not in class'; end if;
  insert into public.teamville_report_feedback values(p_cycle,p_pupil,jsonb_build_object('head_comment',trim(coalesce(p_comment,''))))
  on conflict (cycle_id,pupil_id) do update set feedback=public.teamville_report_feedback.feedback||excluded.feedback;
end $$;

-- 5. Published reports also keep the CA breakdown, class teachers, and class average/position per subject,
--    so families (who cannot read other pupils' marks) still see them.
create or replace function public.teamville_snapshot_report_feedback()
returns trigger language plpgsql security definer set search_path to '' as $$
declare feedback_data jsonb; c public.teamville_term_cycles; mid uuid; parts jsonb; stats jsonb; teachers jsonb;
begin
  select f.feedback into feedback_data from public.teamville_report_feedback f
    join public.teamville_report_runs r on r.cycle_id=f.cycle_id where r.id=new.run_id and f.pupil_id=new.pupil_id;
  if feedback_data is not null then new.payload=new.payload||jsonb_build_object('teacher_feedback',feedback_data); end if;
  select cy.* into c from public.teamville_term_cycles cy join public.teamville_report_runs r on r.cycle_id=cy.id where r.id=new.run_id;
  if c.id is null then return new; end if;
  select coalesce(jsonb_agg(m.name order by m.name),'[]'::jsonb) into teachers from public.teamville_class_access a
    join public.teamville_members m on m.user_id=a.teacher_id where a.class_name=c.class_name and m.active and m.role='teacher';
  new.payload=new.payload||jsonb_build_object('class_teachers',teachers,'format',c.format);
  if c.format='ca3' then
    select id into mid from public.teamville_term_cycles where (class_name,session,term)=(c.class_name,c.session,c.term) and kind='midterm';
    select coalesce(jsonb_object_agg(m.subject,jsonb_build_object('ca1',m.ca1,'ca2',m.ca2,'ca3',m.ca3)),'{}'::jsonb) into parts
      from public.teamville_term_marks m where m.cycle_id=mid and m.pupil_id=new.pupil_id;
    new.payload=new.payload||jsonb_build_object('ca_parts',parts);
  end if;
  with scores as (
    select m.pupil_id, m.subject, case when c.kind='exam' then m.ca+m.exam else m.midterm end as score
    from public.teamville_term_marks m
    join public.teamville_pupils p on p.id=m.pupil_id and p.current_class=c.class_name and p.current_session=c.session and p.enrolment_status='active'
    where m.cycle_id=c.id and m.subject=any(c.subjects) and (case when c.kind='exam' then m.ca is not null and m.exam is not null else m.midterm is not null end)
  )
  select coalesce(jsonb_object_agg(s.subject,jsonb_build_object('average',s.avg,'position',
    (select 1+count(*) from scores o where o.subject=s.subject and o.score>(select me.score from scores me where me.subject=s.subject and me.pupil_id=new.pupil_id)))),'{}'::jsonb)
  into stats from (select subject, round(avg(score),2) as avg from scores group by subject) s;
  new.payload=new.payload||jsonb_build_object('subject_stats',stats);
  return new;
end $$;

-- 6. Midterm maximum comes from the term rules (30 this term) instead of a fixed 40.
create or replace function public.teamville_open_term_cycle(p_class text, p_session text, p_term integer, p_kind text, p_subjects text[], p_midterm_max numeric default 40)
returns uuid language plpgsql security definer set search_path to '' as $$
declare mid uuid; ex uuid; mx numeric;
begin
  if p_kind not in ('midterm','exam') or not coalesce(public.teamville_can_teach(p_class),false) then raise exception 'Class access required'; end if;
  select midterm_max into mx from public.teamville_term_rules where session=p_session and term=p_term;
  mx=coalesce(mx,30);
  perform pg_advisory_xact_lock(hashtextextended(p_class||'/'||p_session||'/'||p_term,0));
  mid=public.teamville_open_term_cycle_unlinked(p_class,p_session,p_term,'midterm',p_subjects,mx);
  ex=public.teamville_open_term_cycle_unlinked(p_class,p_session,p_term,'exam',p_subjects,mx);
  return case p_kind when 'midterm' then mid else ex end;
end $$;

create or replace function public.teamville_review_term_cycle(p_cycle uuid, p_publish boolean, p_note text)
returns uuid language plpgsql security definer set search_path to '' as $$
declare run uuid;c public.teamville_term_cycles;mid_run uuid;begin
 if public.teamville_role() is distinct from 'admin' then raise exception 'Administrator required';end if;
 select * into c from public.teamville_term_cycles where id=p_cycle;
 perform 1 from public.teamville_term_cycles where (class_name,session,term)=(c.class_name,c.session,c.term) order by id for update;
 select * into c from public.teamville_term_cycles where id=p_cycle;
 if p_publish and c.kind='exam' then
  select current_run into mid_run from public.teamville_term_cycles where (class_name,session,term)=(c.class_name,c.session,c.term) and kind='midterm';
  if mid_run is null or exists(select 1 from public.teamville_pupils p where p.current_class=c.class_name and p.current_session=c.session and p.enrolment_status='active'
   and not exists(select 1 from unnest(c.subjects) as u(name) left join public.teamville_term_marks m on m.cycle_id=c.id and m.pupil_id=p.id and m.subject=u.name where m.ca is null or m.exam is null)
   and not exists(select 1 from public.teamville_report_snapshots s where s.run_id=mid_run and s.pupil_id=p.id and not exists(select 1 from unnest(c.subjects) as u(name) join public.teamville_term_marks m on m.cycle_id=c.id and m.pupil_id=p.id and m.subject=u.name where not exists(select 1 from jsonb_array_elements(s.payload->'subjects') r where r->>'subject'=u.name and (r->>'midterm')::numeric=m.ca)))) then raise exception 'Publish the matching updated midterm CA reports before the final reports';end if;
 end if;
 run=public.teamville_review_term_cycle_base(p_cycle,p_publish,p_note);
 if run is not null then update public.teamville_report_snapshots s set payload=payload||jsonb_build_object('ca_is_midterm',true,'raw_total',(select sum((r->>'midterm')::numeric) from jsonb_array_elements(payload->'subjects') r),'raw_maximum',jsonb_array_length(payload->'subjects')*c.midterm_max) where s.run_id=run and payload->>'kind'='midterm';end if;
 return run;
end;$$;

-- 7. This term uses the template: CA1+CA2+CA3 (10 each) = 30, Exam 70.
update public.teamville_term_rules set ca_max=30, exam_max=70, midterm_max=30,
  source_note=source_note||' | From 30 Nov 2026: CA1+CA2+CA3 (10 each) = 30, Exam 70 (school report template).'
where session='2026/2027';
update public.teamville_term_cycles set format='ca3', midterm_max=30 where session='2026/2027';
update public.teamville_term_cycles set format='legacy' where session<>'2026/2027';
alter table public.teamville_term_cycles add constraint midterm_max_matches_format
  check (kind<>'midterm' or (format='legacy' and midterm_max=40) or (format='ca3' and midterm_max=30));

-- 8. Grade 4 re-enters marks in the new format. Keep a full copy in the audit log, then clear.
insert into public.teamville_operation_audit(actor,action,detail)
select (select user_id from public.teamville_members where username='PATRICK'), 'results.marks_cleared_for_new_format',
  jsonb_build_object('class','Grade 4','note','Cleared at administrator request so the teacher can re-enter CA1-CA3 and Exam','marks',coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb))
from public.teamville_term_marks m where m.cycle_id in (select id from public.teamville_term_cycles where session='2026/2027' and class_name='Grade 4');
delete from public.teamville_term_marks where cycle_id in (select id from public.teamville_term_cycles where session='2026/2027' and class_name='Grade 4');
