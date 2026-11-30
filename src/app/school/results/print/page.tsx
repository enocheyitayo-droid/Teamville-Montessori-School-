import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {SchoolLink as Link} from '@/components/school-link';
import {requireSchoolAccount} from '@/lib/teamville-school/auth';
import {currentSchoolSession,schoolClassOptions} from '@/lib/teamville-school/model';
import type {TermCycle} from '@/lib/teamville-school/term-results';

export const metadata: Metadata = {title: 'Print reports'};
const stateLabel:Record<string,string>={draft:'Teacher still entering',returned:'Returned to teacher',submitted:'Submitted · awaiting approval',published:'Published to families'};

// One place to print every class's report cards. Teachers see only their own classes (RLS).
export default async function PrintReports(){
 const {client,member}=await requireSchoolAccount();
 if(!['admin','teacher'].includes(member.role))notFound();
 const result=await client.from('teamville_term_cycles').select('id,class_name,term,kind,state').eq('session',currentSchoolSession).order('term');
 if(result.error)throw new Error('Unable to load report sheets.');
 const cycles=result.data as Pick<TermCycle,'id'|'class_name'|'term'|'kind'|'state'>[];
 const terms=[...new Set(cycles.map(c=>c.term))].sort();
 const order=(name:string)=>{const i=schoolClassOptions.indexOf(name);return i<0?99:i;};
 return <main id="main-content" className="sp-main">
  <div className="sp-top"><div>
   <span className="sp-eyebrow">Report cards · {currentSchoolSession}</span>
   <h1>Print reports</h1>
   <p>Choose a class to open every pupil’s report, one per page, ready to print or save as PDF.</p>
  </div></div>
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
