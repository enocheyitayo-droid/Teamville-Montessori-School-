import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {SchoolLink as Link} from '@/components/school-link';
import {requireSchoolAccount} from '@/lib/teamville-school/auth';
import {currentSchoolSession,readablePupilName,schoolClassOptions} from '@/lib/teamville-school/model';
import type {TermCycle} from '@/lib/teamville-school/term-results';
import {saveReportSettings} from '@/lib/teamville-school/report-actions';

export const metadata: Metadata = {title: 'Print reports'};
const stateLabel:Record<string,string>={draft:'Teacher still entering',returned:'Returned to teacher',submitted:'Submitted · awaiting approval',published:'Published to families'};

// One place to print every class's report cards. Teachers see only their own classes (RLS).
export default async function PrintReports({searchParams}:{searchParams:Promise<{q?:string;settingsSaved?:string;error?:string}>}){
 const {client,member}=await requireSchoolAccount(),sp=await searchParams,search=(sp.q||'').trim().slice(0,80);
 if(!['admin','teacher'].includes(member.role))notFound();
 const [result,rosterAll,access,settingsRows]=await Promise.all([
  client.from('teamville_term_cycles').select('id,class_name,term,kind,state,subjects').eq('session',currentSchoolSession).order('term'),
  client.from('teamville_pupils').select('id,current_class').eq('enrolment_status','active'),
  client.from('teamville_class_access').select('class_name,teamville_members!teamville_class_access_teacher_id_fkey(name,active)'),
  client.from('teamville_report_settings').select('term,head_name,term_end,next_term').eq('session',currentSchoolSession),
 ]);
 if(result.error||rosterAll.error)throw new Error('Unable to load report sheets.');
 const cycles=result.data as Pick<TermCycle,'id'|'class_name'|'term'|'kind'|'state'|'subjects'>[];
 const marks=cycles.length?await client.from('teamville_term_marks').select('cycle_id,pupil_id,subject,midterm,exam').in('cycle_id',cycles.map(c=>c.id)):{data:[],error:null};
 if(marks.error)throw new Error('Unable to load report progress.');
 // Every class with pupils is listed, even before its teacher opens a results sheet.
 const display=['Preschool','Nursery 1','Nursery 2','LDC 1','LDC 2','Grade 1','Grade 2','Grade 3','Grade 4','Grade 5'];
 const rank=(name:string)=>{const i=display.indexOf(name);return i<0?99:i;};
 const pupilsIn=(name:string)=>(rosterAll.data||[]).filter(p=>p.current_class===name).map(p=>p.id as string);
 const allClasses=[...new Set([...schoolClassOptions.filter(c=>pupilsIn(c).length),...cycles.map(c=>c.class_name)])].sort((a,b)=>rank(a)-rank(b)||a.localeCompare(b));
 const terms=[...new Set([1,...cycles.map(c=>c.term)])].sort();
 // Class teachers (admins see all classes; a teacher's own view may only list their classes).
 const teachers=new Map<string,string[]>();
 if(!access.error)for(const row of (access.data||[]) as {class_name:string;teamville_members:{name:string;active:boolean}|{name:string;active:boolean}[]|null}[]){
  const people=[row.teamville_members].flat().filter((m):m is {name:string;active:boolean}=>!!m&&m.active);
  if(people.length)teachers.set(row.class_name,[...(teachers.get(row.class_name)||[]),...people.map(m=>m.name)]);
 }
 const progress=(c:{id:string;class_name:string;kind:string;subjects:string[]})=>{
  const ids=new Set(pupilsIn(c.class_name)),rows=(marks.data||[]).filter(m=>m.cycle_id===c.id&&ids.has(m.pupil_id as string)&&c.subjects.includes(m.subject as string)&&(c.kind==='exam'?m.exam!=null:m.midterm!=null));
  const perPupil=new Map<string,number>();for(const m of rows)perPupil.set(m.pupil_id as string,(perPupil.get(m.pupil_id as string)||0)+1);
  return {entered:rows.length,needed:ids.size*c.subjects.length,complete:[...perPupil.values()].filter(n=>n>=c.subjects.length).length,pupils:ids.size};
 };
 // Pupil search: every word typed must appear in the name or admission number (any order, any case).
 let found:{id:string;name:string;current_class:string|null;admission_number:string|null}[]=[];
 if(search){
  const roster=await client.from('teamville_pupils').select('id,name,current_class,admission_number').eq('enrolment_status','active').order('name');
  if(roster.error)throw new Error('Unable to search pupils.');
  const words=search.toLowerCase().split(/\s+/);
  found=(roster.data as typeof found).filter(p=>{const text=`${readablePupilName(p.name)} ${p.admission_number||''}`.toLowerCase();return words.every(w=>text.includes(w));}).slice(0,20);
 }
 return <main id="main-content" className="sp-main">
  <div className="sp-top"><div>
   <span className="sp-eyebrow">Report cards · {currentSchoolSession}</span>
   <h1>Print reports</h1>
   <p>Search for one pupil, or choose a class to open every pupil’s report, one per page, ready to print or save as PDF.</p>
  </div></div>
  <section className="sp-panel">
   <form method="get" className="sp-print-search" role="search"><label>Find a pupil<input type="search" name="q" defaultValue={search} placeholder="Type a name or admission number" maxLength={80}/></label><button className="sp-button">Search</button></form>
   {search&&!found.length&&<p className="sp-empty">No pupil matches “{search}”.</p>}
   {found.length>0&&<div className="sp-print-classes">{found.map(p=>{const own=cycles.filter(c=>c.class_name===p.current_class);return <article key={p.id} className="sp-print-class">
    <h3>{readablePupilName(p.name)}</h3><p className="sp-small">{p.current_class||'No class'}{p.admission_number?` · ${p.admission_number}`:''}</p>
    {!own.length&&<p className="sp-small">No results entered for this class yet.</p>}
    {own.map(c=><div key={c.id} className="sp-print-row"><Link className="sp-button sp-secondary" href={`/school/results/reports?cycle=${c.id}&pupil=${p.id}`}>Term {c.term} · {c.kind==='midterm'?'Midterm report':'Final report'}</Link><small>{stateLabel[c.state]||c.state}</small></div>)}
    <div className="sp-print-row"><Link href={`/school/pupils/${p.id}#student-reports`}>Past years’ reports →</Link></div>
   </article>;})}</div>}
  </section>
  {sp.settingsSaved&&<p role="status" className="sp-success">Report details saved. They now appear on every report card for that term.</p>}
  {sp.error==='settings'&&<p role="alert" className="sp-alert">Report details could not be saved. Please check the dates and try again.</p>}
  {terms.map(term=>{const st=((settingsRows.error?[]:settingsRows.data)||[]).find((x:{term:number})=>x.term===term) as {head_name?:string|null;term_end?:string|null;next_term?:string|null}|undefined;return <section key={term} className="sp-panel">
   <h2>Term {term}</h2>
   {member.role==='admin'&&<form action={saveReportSettings} className="sp-report-settings">
    <input type="hidden" name="term" value={term}/>
    <h3>Shown on every Term {term} report card</h3>
    <label>Head of school’s name<input name="head_name" maxLength={120} defaultValue={st?.head_name??'Mrs Eleshinla Titilope'}/></label>
    <label>End of term<input type="date" name="term_end" defaultValue={st?.term_end??(term===1?'2026-12-10':'')}/></label>
    <label>Next term begins<input type="date" name="next_term" defaultValue={st?.next_term??(term===1?'2027-01-04':'')}/></label>
    <button className="sp-button sp-secondary">Save report details</button>
   </form>}
   <p className="sp-small">Open a class to print a draft for every pupil, including sheets with missing marks. Missing entries stay blank and those cards are clearly marked incomplete; only complete results can be submitted and approved for families.</p>
   <div className="sp-print-classes">{allClasses.map(name=><article key={name} className="sp-print-class">
    <h3>{name}</h3>
    <p className="sp-print-teacher">{teachers.get(name)?.length?`Teacher: ${teachers.get(name)!.join(', ')}`:'No teacher assigned'}</p>
    {(['midterm','exam'] as const).map(kind=>{const c=cycles.find(x=>x.term===term&&x.class_name===name&&x.kind===kind);const label=kind==='midterm'?'Midterm reports':'Final reports';
     if(!c)return <div key={kind} className="sp-print-row"><span className="sp-button sp-secondary" aria-disabled="true">{label}</span><small>Not started · teacher hasn’t opened this sheet</small></div>;
     const p=progress(c);
     return <div key={kind} className="sp-print-row"><Link className="sp-button sp-secondary" href={`/school/results/reports?cycle=${c.id}`}>{label}</Link><small>{stateLabel[c.state]||c.state} · {p.entered} of {p.needed} marks · {p.complete} of {p.pupils} reports ready</small></div>;})}
   </article>)}</div>
  </section>;})}
 </main>;
}
