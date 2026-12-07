begin;
alter table public.teamville_term_cycles add column assessment_mode text not null default 'ca_exam' check(assessment_mode in ('ca_exam','exam_only'));
update public.teamville_term_cycles set assessment_mode='exam_only' where kind='exam' and class_name in ('Preschool','LDC 1','LDC 2','Nursery 1','Nursery 2');

-- Grades 1–5 use a single CA /40 and an examination /60. Proportionally convert
-- existing 2026/2027 CA /30 and examination /70 marks without changing percentages.
alter table public.teamville_term_cycles alter column format set default 'legacy';
alter table public.teamville_term_cycles drop constraint if exists midterm_max_matches_format;
update public.teamville_term_cycles set format='legacy',midterm_max=40
 where session='2026/2027' and class_name in ('Grade 1','Grade 2','Grade 3','Grade 4','Grade 5');
alter table public.teamville_term_cycles add constraint midterm_max_matches_format
 check (kind<>'midterm' or (format='legacy' and midterm_max=40) or (format='ca3' and midterm_max=30));
update public.teamville_term_rules set ca_max=40,exam_max=60,midterm_max=40,
 source_note=source_note||' | Grades 1–5: one CA /40 + examination /60 = total /100.'
 where session='2026/2027';

-- Lower classes receive a single exam sheet. Grades 1–5 retain the linked CA/exam sheets.
create or replace function public.teamville_open_term_cycle(p_class text,p_session text,p_term integer,p_kind text,p_subjects text[],p_midterm_max numeric default 40) returns uuid language plpgsql security definer set search_path='' as $$
declare mid uuid;ex uuid;lower_class boolean;
begin
 if p_class not in ('Preschool','LDC 1','LDC 2','Nursery 1','Nursery 2','Grade 1','Grade 2','Grade 3','Grade 4','Grade 5') or not coalesce(public.teamville_can_teach(p_class),false) then raise exception 'Class access required';end if;
 lower_class=p_class in ('Preschool','LDC 1','LDC 2','Nursery 1','Nursery 2');
 if lower_class then
  if p_kind<>'exam' then raise exception 'Lower classes use exam-only reports';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_class||'/'||p_session||'/'||p_term,0));
  ex=public.teamville_open_term_cycle_unlinked(p_class,p_session,p_term,'exam',p_subjects,40);
  update public.teamville_term_cycles set assessment_mode='exam_only' where id=ex;
  return ex;
 end if;
 if p_kind not in ('midterm','exam') then raise exception 'Invalid result type';end if;
 if p_kind='midterm' and p_midterm_max<>40 then raise exception 'Midterm CA is out of 40';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_class||'/'||p_session||'/'||p_term,0));
 mid=public.teamville_open_term_cycle_unlinked(p_class,p_session,p_term,'midterm',p_subjects,40);
 ex=public.teamville_open_term_cycle_unlinked(p_class,p_session,p_term,'exam',p_subjects,40);
 update public.teamville_term_cycles set format='legacy',midterm_max=40,assessment_mode='ca_exam' where id in (mid,ex);
 return case p_kind when 'midterm' then mid else ex end;
end;$$;

create or replace function public.teamville_sync_ca_marks() returns trigger language plpgsql security definer set search_path='' as $$
declare c public.teamville_term_cycles;paired public.teamville_term_cycles;score numeric;
begin
 if pg_trigger_depth()>1 then return new;end if;
 select * into c from public.teamville_term_cycles where id=new.cycle_id;
 if c.assessment_mode='exam_only' then return new;end if;
 if tg_op='UPDATE' then
  if (c.kind='midterm' and new.midterm is not distinct from old.midterm) or (c.kind='exam' and new.ca is not distinct from old.ca) then return new;end if;
 end if;
 select * into paired from public.teamville_term_cycles where (class_name,session,term)=(c.class_name,c.session,c.term) and kind<>c.kind and assessment_mode='ca_exam' for update;
 if paired.id is null or not (new.subject=any(paired.subjects)) then raise exception 'Matching midterm and final subject sheet required';end if;
 score=case c.kind when 'midterm' then new.midterm else new.ca end;
 if score is null and not exists(select 1 from public.teamville_term_marks where cycle_id=paired.id and pupil_id=new.pupil_id and subject=new.subject) then return new;end if;
 update public.teamville_term_cycles set state=case when state in ('submitted','published') then 'returned' else state end,review_note=case when state in ('submitted','published') then 'CA updated in the linked report. Check and submit a new version for approval.' else review_note end,updated_at=now() where id=paired.id;
 if c.kind='midterm' then
  insert into public.teamville_term_marks(cycle_id,pupil_id,subject,ca,recorded_by) values(paired.id,new.pupil_id,new.subject,score,new.recorded_by) on conflict(cycle_id,pupil_id,subject) do update set ca=excluded.ca,recorded_by=excluded.recorded_by,updated_at=now();
 else
  insert into public.teamville_term_marks(cycle_id,pupil_id,subject,midterm,recorded_by) values(paired.id,new.pupil_id,new.subject,score,new.recorded_by) on conflict(cycle_id,pupil_id,subject) do update set midterm=excluded.midterm,recorded_by=excluded.recorded_by,updated_at=now();
 end if;
 return new;
end;$$;

-- Convert stored source marks while the new CA link trigger is active, so existing
-- CA scores are copied onto the paired exam sheets at the same /40 scale.
update public.teamville_term_marks m set midterm=round(m.midterm*4/3,2)
 from public.teamville_term_cycles c
 where c.id=m.cycle_id and c.kind='midterm' and c.session='2026/2027'
   and c.class_name in ('Grade 1','Grade 2','Grade 3','Grade 4','Grade 5') and m.midterm is not null;
update public.teamville_term_marks m set exam=round(m.exam*60/70,2)
 from public.teamville_term_cycles c
 where c.id=m.cycle_id and c.kind='exam' and c.session='2026/2027'
   and c.class_name in ('Grade 1','Grade 2','Grade 3','Grade 4','Grade 5') and m.exam is not null;

create or replace function public.teamville_save_term_marks(p_cycle uuid,p_rows jsonb,p_submit boolean) returns void language plpgsql security definer set search_path='' as $$
declare c public.teamville_term_cycles;rules public.teamville_term_rules;r jsonb;pid uuid;s text;ca numeric;ex numeric;mid numeric;
begin
 select * into c from public.teamville_term_cycles where id=p_cycle for update;
 if c.id is null or not coalesce(public.teamville_can_teach(c.class_name),false) then raise exception 'Class access required';end if;
 if c.state not in ('draft','returned') then raise exception 'Submitted results are locked';end if;
 select * into rules from public.teamville_term_rules where session=c.session and term=c.term;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then raise exception 'Invalid score rows';end if;
 if (select count(distinct (x->>'id')||'/'||(x->>'subject')) from jsonb_array_elements(p_rows) x)<>jsonb_array_length(p_rows) then raise exception 'Duplicate pupil subject';end if;
 for r in select * from jsonb_array_elements(p_rows) loop
  pid=(r->>'id')::uuid;s=trim(r->>'subject');
  if s is null or not (s=any(c.subjects)) or not exists(select 1 from public.teamville_pupils where id=pid and current_class=c.class_name and current_session=c.session and enrolment_status='active') then raise exception 'Pupil or subject not in this class';end if;
  ca=null;ex=null;mid=null;
  if c.kind='exam' then
   if coalesce(r->>'midterm','')<>'' then raise exception 'Exam rows cannot include a midterm score';end if;
   if c.assessment_mode='exam_only' then
    if coalesce(r->>'exam','')<>'' then if (r->>'exam') !~ '^[0-9]+([.][0-9]{1,2})?$' then raise exception 'Invalid exam mark';end if;ex=(r->>'exam')::numeric;end if;
    if ex<0 or ex>100 then raise exception 'Exam marks must be from 0 to 100';end if;ca=0;
   else
    if coalesce(r->>'ca','')<>'' then if (r->>'ca') !~ '^[0-9]+([.][0-9]{1,2})?$' then raise exception 'Invalid CA mark';end if;ca=(r->>'ca')::numeric;end if;
    if coalesce(r->>'exam','')<>'' then if (r->>'exam') !~ '^[0-9]+([.][0-9]{1,2})?$' then raise exception 'Invalid exam mark';end if;ex=(r->>'exam')::numeric;end if;
    if ca<0 or ca>rules.ca_max or ex<0 or ex>rules.exam_max then raise exception 'Marks exceed approved maximum';end if;
   end if;
  else
   if c.assessment_mode='exam_only' then raise exception 'Lower classes use exam-only reports';end if;
   if coalesce(r->>'ca','')<>'' or coalesce(r->>'exam','')<>'' then raise exception 'Use the midterm column for midterm reports';end if;
   if coalesce(r->>'midterm','')<>'' then if (r->>'midterm') !~ '^[0-9]+([.][0-9]{1,2})?$' then raise exception 'Invalid midterm mark';end if;mid=(r->>'midterm')::numeric;end if;
   if mid<0 or mid>c.midterm_max then raise exception 'Marks exceed approved maximum';end if;
  end if;
  insert into public.teamville_term_marks(cycle_id,pupil_id,subject,ca,exam,midterm,recorded_by) values(c.id,pid,s,ca,ex,mid,auth.uid()) on conflict(cycle_id,pupil_id,subject) do update set ca=excluded.ca,exam=excluded.exam,midterm=excluded.midterm,recorded_by=auth.uid(),updated_at=now();
 end loop;
 if p_submit and not exists(select 1 from public.teamville_term_marks m where m.cycle_id=c.id and (m.ca is not null or m.exam is not null or m.midterm is not null)) then raise exception 'Enter marks before submitting';end if;
 update public.teamville_term_cycles set state=case when p_submit then 'submitted' else 'draft' end,updated_at=now() where id=c.id;
 insert into public.teamville_operation_audit(actor,action,record_id,detail) values(auth.uid(),case when p_submit then 'results.submitted' else 'results.marks_saved' end,c.id,jsonb_build_object('rows',jsonb_array_length(p_rows),'assessment_mode',c.assessment_mode));
end;$$;

create or replace function public.teamville_review_term_cycle(p_cycle uuid,p_publish boolean,p_note text) returns uuid language plpgsql security definer set search_path='' as $$
declare run uuid;c public.teamville_term_cycles;mid_run uuid;
begin
 if public.teamville_role() is distinct from 'admin' then raise exception 'Administrator required';end if;
 select * into c from public.teamville_term_cycles where id=p_cycle;
 if p_publish and c.kind='exam' and c.assessment_mode='ca_exam' then
  select current_run into mid_run from public.teamville_term_cycles where (class_name,session,term)=(c.class_name,c.session,c.term) and kind='midterm';
  if mid_run is null or exists(select 1 from public.teamville_pupils p where p.current_class=c.class_name and p.current_session=c.session and p.enrolment_status='active'
   and not exists(select 1 from unnest(c.subjects) as u(name) left join public.teamville_term_marks m on m.cycle_id=c.id and m.pupil_id=p.id and m.subject=u.name where m.ca is null or m.exam is null)
   and not exists(select 1 from public.teamville_report_snapshots s where s.run_id=mid_run and s.pupil_id=p.id and not exists(select 1 from unnest(c.subjects) as u(name) join public.teamville_term_marks m on m.cycle_id=c.id and m.pupil_id=p.id and m.subject=u.name where not exists(select 1 from jsonb_array_elements(s.payload->'subjects') r where r->>'subject'=u.name and (r->>'midterm')::numeric=m.ca)))) then raise exception 'Publish the matching updated midterm CA reports before the final reports';end if;
 end if;
 if c.assessment_mode='exam_only' and p_publish then update public.teamville_term_marks set ca=0 where cycle_id=c.id and exam is not null and ca is distinct from 0;end if;
 run=public.teamville_review_term_cycle_base(p_cycle,p_publish,p_note);
 if run is not null then
  if c.assessment_mode='exam_only' then
   with raw as(select s.id,s.payload,sum((item->>'exam')::numeric) total,jsonb_agg(jsonb_set(jsonb_set(jsonb_set(item,'{ca}','null'::jsonb,true),'{total}',to_jsonb((item->>'exam')::numeric),true),'{grade}',to_jsonb((select b->>'grade' from jsonb_array_elements((s.payload->'bands')) b where (b->>'min')::numeric<=((item->>'exam')::numeric) order by (b->>'min')::numeric desc limit 1)),true) order by ord) subjects from public.teamville_report_snapshots s cross join lateral jsonb_array_elements(s.payload->'subjects') with ordinality as t(item,ord) where s.run_id=run group by s.id,s.payload),graded as(select raw.*,round(total/jsonb_array_length(payload->'subjects'),2) average,(select b->>'grade' from jsonb_array_elements(payload->'bands') b where (b->>'min')::numeric<=round(total/jsonb_array_length(payload->'subjects'),2) order by (b->>'min')::numeric desc limit 1) grade from raw)
   update public.teamville_report_snapshots s set payload=g.payload||jsonb_build_object('subjects',g.subjects,'total',round(g.total,2),'maximum',jsonb_array_length(g.payload->'subjects')*100,'average',g.average,'grade',g.grade,'ca_max',0,'exam_max',100,'assessment_mode','exam_only') from graded g where s.id=g.id;
  else
   update public.teamville_report_snapshots s set payload=s.payload||jsonb_build_object('ca_is_midterm',true,'raw_total',(select sum((r->>'midterm')::numeric) from jsonb_array_elements(payload->'subjects') r),'raw_maximum',jsonb_array_length(payload->'subjects')*40) where s.run_id=run and payload->>'kind'='midterm';
  end if;
  with positions as(select id,rank() over(order by (payload->>'total')::numeric desc) position from public.teamville_report_snapshots where run_id=run)
  update public.teamville_report_snapshots s set payload=s.payload||jsonb_build_object('position',pos.position,'ranked_pupils',(select count(*) from positions),'cohort_pupils',(select cohort_count from public.teamville_report_runs where id=run),'provisional',(select count(*) from positions)<(select cohort_count from public.teamville_report_runs where id=run)) from positions pos where s.id=pos.id;
 end if;
 return run;
end;$$;

alter function public.teamville_open_term_cycle(text,text,integer,text,text[],numeric) owner to postgres;
revoke all on function public.teamville_open_term_cycle(text,text,integer,text,text[],numeric) from public,anon;
grant execute on function public.teamville_open_term_cycle(text,text,integer,text,text[],numeric) to authenticated;
revoke all on function public.teamville_save_term_marks(uuid,jsonb,boolean) from public,anon;
grant execute on function public.teamville_save_term_marks(uuid,jsonb,boolean) to authenticated;
revoke all on function public.teamville_review_term_cycle(uuid,boolean,text) from public,anon;
grant execute on function public.teamville_review_term_cycle(uuid,boolean,text) to authenticated;
commit;
