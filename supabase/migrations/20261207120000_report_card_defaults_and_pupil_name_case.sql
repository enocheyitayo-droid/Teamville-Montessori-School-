begin;

-- Normalize stored pupil names so exports and report snapshots use one style.
update public.teamville_pupils
set name = initcap(lower(regexp_replace(trim(name), '\s+', ' ', 'g')))
where name is distinct from initcap(lower(regexp_replace(trim(name), '\s+', ' ', 'g')));

-- Keep already published report names in step with the pupil register.
update public.teamville_report_snapshots as report
set payload = jsonb_set(report.payload, '{pupil_name}', to_jsonb(pupil.name), true)
from public.teamville_pupils as pupil
where report.pupil_id = pupil.id
  and report.payload->>'pupil_name' is distinct from pupil.name;

commit;
