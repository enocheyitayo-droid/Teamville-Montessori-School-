import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {SchoolLink as Link} from '@/components/school-link';
import {requireSchoolAccount} from '@/lib/teamville-school/auth';
import {currentSchoolSession,readablePupilName,schoolClassOptions} from '@/lib/teamville-school/model';
import type {TermCycle} from '@/lib/teamville-school/term-results';

export const metadata: Metadata = {title: 'Print reports'};
const stateLabel:Record<string,string>={draft:'Teacher still entering',returned:'Returned to teacher',submitted:'Submitted · awaiting approval',published:'Published to families'};

// One place to print every class's report cards. Teachers see only their own classes (RLS).
export default async function PrintReports({searchParams}:{searchParams:Promise<{q?:string}>}){
 const {client,member}=await requireSchoolAccount(),search=((await searchParams).q||'').trim().slice(0,80);
 if(!['admin','teacher'].includes(member.role))notFound();
 const result=await client.from('teamville_term_cycles').select('id,class_name,term,kind,state').eq('session',currentSchoolSession).order('term');
 if(result.error)throw new Error('Unable to load report sheets.');
 const cycles=result.data as Pick<TermCycle,'id'|'class_name'|'term'|'kind'|'state'>[];
 const terms=[...new Set(cycles.map(c=>c.term))].sort();
 const order=(name:string)=>{const i=schoolClassOptions.indexOf(name);return i<0?99:i;};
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
  {!terms.length&&<p className="sp-empty">No class has started entering results yet.</p>}
  {terms.map(term=>{const classes=[...new Set(cycles.filter(c=>c.term===term).map(c=>c.class_name))].sort((a,b)=>order(a)-order(b)||a.localeCompare(b));return <section key={term} className="sp-panel">
   <h2>Term {term}</h2>
   <div className="sp-print-classes">{classes.map(name=><article key={name} className="sp-print-class">
    <h3>{name}</h3>
    {(['midterm','exam'] as const).map(kind=>{const c=cycles.find(x=>x.term===term&&x.class_name===name&&x.kind===kind);const label=kind==='midterm'?'Midterm reports':'Final reports';
     return c?<div key={kind} className="sp-print-row"><Link className="sp-button sp-secondary" href={`/school/results/reports?cycle=${c.id}`}>{label}</Link><small>{stateLabel[c.state]||c.state}</small></div>
      :<div key={kind} className="sp-print-row"><span className="sp-button sp-secondary" aria-disabled="true">{label}</span><small>Not started</small></div>;})}
   </article>)}</div>
  </section>;})}
 </main>;
}
