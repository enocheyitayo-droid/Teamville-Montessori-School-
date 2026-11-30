import type {Metadata} from 'next';
import Link from 'next/link';
import {requireSchoolAdmin} from '@/lib/teamville-school/auth';
import {readablePupilName,schoolClassOptions} from '@/lib/teamville-school/model';
import {pupilBaseUsername,pupilNameParts,pupilUsername} from '@/lib/teamville-school/pupil-logins';
import {createPupilLogins} from '@/lib/teamville-school/pupil-login-actions';
import {SchoolPrintButton} from '@/components/school-print-button';
import {SchoolSubmit} from '@/components/school-submit';
import {siteOrigin} from '@/lib/site-settings';

export const metadata: Metadata = {title: 'Pupil logins'};
// Creating logins for the whole school can take a while; re-running safely skips pupils who already have one.
export const maxDuration = 300;

export default async function PupilLogins({searchParams}:{searchParams:Promise<{class?:string;created?:string;failed?:string;error?:string}>}){
 const {client}=await requireSchoolAdmin(),q=await searchParams;
 const [pupils,links,members]=await Promise.all([
  client.from('teamville_pupils').select('id,name,current_class').eq('enrolment_status','active').order('name'),
  client.from('teamville_student_access').select('user_id,pupil_id'),
  client.from('teamville_members').select('user_id,username,role,active'),
 ]);
 if(pupils.error||links.error||members.error)throw new Error('Unable to load pupil logins.');
 const all=pupils.data as {id:string;name:string;current_class:string|null}[];
 const classes=schoolClassOptions.filter(c=>all.some(p=>p.current_class===c));
 const className=classes.includes(q.class||'')?q.class!:classes[0]||'';
 const people=new Map((members.data||[]).map(m=>[m.user_id as string,m as {username:string|null;role:string;active:boolean}]));
 const loginFor=new Map((links.data||[]).flatMap(l=>{const m=people.get(l.user_id as string);return m?.role==='student'?[[l.pupil_id as string,m]]:[];}));
 // Preview the usernames the button would create, in the same order the action uses.
 const taken=new Set((members.data||[]).flatMap(m=>m.username?[m.username as string]:[]));
 const rows=all.filter(p=>p.current_class===className).map(p=>{const login=loginFor.get(p.id);const proposed=login?null:pupilUsername(p.name,taken);if(proposed)taken.add(proposed);return {pupil:p,login,proposed};});
 const missing=rows.filter(r=>!r.login).length,withLogin=rows.filter(r=>r.login?.username);
 const portal=`${siteOrigin()}/school/login`;
 return <main id="main-content" className="sp-main sp-print-document">
  <div className="sp-no-print">
   <Link href="/school/staff" className="sp-back">← Accounts & access</Link>
   <div className="sp-top"><div>
    <span className="sp-eyebrow">Administrator only</span>
    <h1>Pupil logins</h1>
    <p>Pupils sign in with their <strong>surname</strong> as the username and their <strong>first name</strong> as the password. Parents use their child’s login to see results, report cards, fees and notices.</p>
   </div></div>
   {(()=>{const schoolMissing=all.filter(p=>p.current_class&&!loginFor.has(p.id)).length;return schoolMissing>0&&<form action={createPupilLogins} className="sp-panel sp-login-create"><input type="hidden" name="class" value="__all__"/><h2>Whole school</h2><p className="sp-small">{schoolMissing} {schoolMissing===1?'pupil has':'pupils have'} no login yet. One click creates them all (this can take a minute or two).</p><SchoolSubmit pendingLabel="Creating logins for the whole school…">Create logins for the whole school</SchoolSubmit></form>;})()}
   {q.created&&<p role="status" className="sp-success">{q.created} {q.created==='1'?'login':'logins'} created{q.failed&&q.failed!=='0'?` · ${q.failed} could not be created, please try again`:''}.</p>}
   {q.error&&<p role="alert" className="sp-alert">Logins could not be created. Please try again.</p>}
   <form method="get" className="sp-class-selector"><label>Class<select name="class" defaultValue={className}>{classes.map(c=><option key={c}>{c}</option>)}</select></label><button className="sp-button sp-secondary">Open class</button></form>
  </div>
  <section className="sp-panel">
   <div className="sp-panel-heading">
    <div><h2>{className} · pupil logins</h2><p className="sp-small sp-no-print">{rows.length-missing} of {rows.length} pupils have a login.</p></div>
    {withLogin.length>0&&<SchoolPrintButton label="Print login list"/>}
   </div>
   {missing>0&&<form action={createPupilLogins} className="sp-no-print sp-login-create">
    <input type="hidden" name="class" value={className}/>
    <SchoolSubmit pendingLabel="Creating logins…">Create logins for {missing} {missing===1?'pupil':'pupils'}</SchoolSubmit>
    <small>Tip: create one pupil’s login first (button in the list), sign in with it, then do the rest of the class.</small>
   </form>}
   <p className="sp-print-only">Teamville Montessori School · Sign in at {portal} · Username: surname · Password: first name</p>
   <div className="sp-table-wrap"><table className="sp-table">
    <thead><tr><th>Pupil</th><th>Username</th><th>Password</th><th className="sp-no-print">Status</th></tr></thead>
    <tbody>{rows.map(({pupil,login,proposed})=><tr key={pupil.id} className={login?'':'sp-no-print'}>
     <td>{readablePupilName(pupil.name)}</td>
     {(()=>{const [surname,first]=pupilNameParts(pupil.name),account=login?.username||proposed,shortcut=account&&account===pupilBaseUsername(surname,first);
       return <><td><strong>{shortcut?surname:account||'—'}</strong>{!shortcut&&account&&<small className="sp-small"><br/>Same name as another pupil: use this full username</small>}</td><td><strong>{first?first.charAt(0)+first.slice(1).toLowerCase():'—'}</strong></td></>;})()}
     <td className="sp-no-print">{login?(login.active?'Ready':'Suspended'):<form action={createPupilLogins}><input type="hidden" name="class" value={className}/><input type="hidden" name="pupil" value={pupil.id}/><SchoolSubmit pendingLabel="Creating…">Create this login</SchoolSubmit></form>}</td>
    </tr>)}</tbody>
   </table></div>
  </section>
 </main>;
}
