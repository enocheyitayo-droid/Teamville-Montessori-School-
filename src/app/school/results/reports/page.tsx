import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {SchoolLink as Link} from '@/components/school-link';
import {SchoolPrintButton} from '@/components/school-print-button';
import {requireSchoolAccount} from '@/lib/teamville-school/auth';
import {validMemberId} from '@/lib/teamville-school/access-input';
import {readablePupilName,schoolPupilColumns,type SchoolPupil} from '@/lib/teamville-school/model';
import {makePupilReport,rankPupilReports,type PupilReport,type ReportSnapshot,type TermCycle,type TermMark,type TermRules} from '@/lib/teamville-school/term-results';
import {SchoolReportSheet,type ReportSettings} from '../../_components/report-sheet';
import {attendanceSummary,subjectClassStats} from '@/lib/teamville-school/report-extras';

export const metadata: Metadata = {title: 'Pupil reports'};

// Staff download of report cards: one pupil (?pupil=) or the whole class, one card per printed page.
// Reads use the signed-in user's session, so RLS limits teachers to their assigned classes.
export default async function PupilReportDownloads({searchParams}:{searchParams:Promise<{cycle?:string;pupil?:string}>}){
 const {client,member}=await requireSchoolAccount();
 if(!['admin','teacher'].includes(member.role))notFound();
 const q=await searchParams,cycleId=q.cycle||'',only=q.pupil||'';
 if(!validMemberId(cycleId)||(only&&!validMemberId(only)))notFound();
 const c=await client.from('teamville_term_cycles').select('*').eq('id',cycleId).maybeSingle();
 if(c.error||!c.data)notFound();
 const cycle=c.data as TermCycle,published=cycle.state==='published'&&cycle.current_run;
 const midCycle=cycle.format==='ca3'&&cycle.kind==='exam'?await client.from('teamville_term_cycles').select('id').eq('class_name',cycle.class_name).eq('session',cycle.session).eq('term',cycle.term).eq('kind','midterm').maybeSingle():{data:cycle.format==='ca3'?{id:cycle.id}:null,error:null};
 const [p,m,r,f,snaps,partsRows,settingsRow,access]=await Promise.all([
  client.from('teamville_pupils').select(schoolPupilColumns+',gender').eq('current_class',cycle.class_name).eq('current_session',cycle.session).eq('enrolment_status','active').order('name'),
  client.from('teamville_term_marks').select('*').eq('cycle_id',cycle.id),
  client.from('teamville_term_rules').select('*').eq('session',cycle.session).eq('term',cycle.term).single(),
  client.from('teamville_report_feedback').select('pupil_id,feedback').eq('cycle_id',cycle.id),
  published?client.from('teamville_report_snapshots').select('*').eq('run_id',cycle.current_run):Promise.resolve({data:[],error:null}),
  midCycle.data?client.from('teamville_term_marks').select('pupil_id,subject,ca1,ca2,ca3').eq('cycle_id',midCycle.data.id):Promise.resolve({data:[],error:null}),
  client.from('teamville_report_settings').select('head_name,term_end,next_term').eq('session',cycle.session).eq('term',cycle.term).maybeSingle(),
  client.from('teamville_class_access').select('teamville_members!teamville_class_access_teacher_id_fkey(name,active,role)').eq('class_name',cycle.class_name),
 ]);
 if(p.error||m.error||r.error||f.error||snaps.error)throw new Error('Unable to load pupil reports.');
 const pupils=p.data as unknown as (SchoolPupil&{gender?:string|null})[],rules=r.data as TermRules;
 // Optional extras: a failed read leaves those parts of the card blank rather than breaking the download.
 const parts=(partsRows.error?[]:partsRows.data||[]) as {pupil_id:string;subject:string;ca1:number|null;ca2:number|null;ca3:number|null}[];
 const caParts=(id:string)=>Object.fromEntries(parts.filter(x=>x.pupil_id===id).map(x=>[x.subject,{ca1:x.ca1,ca2:x.ca2,ca3:x.ca3}]));
 const settings=(settingsRow.error?null:settingsRow.data) as ReportSettings|null;
 const teachers=access.error?[]:((access.data||[]) as {teamville_members:{name:string;active:boolean;role:string}|{name:string;active:boolean;role:string}[]|null}[]).flatMap(row=>[row.teamville_members].flat()).filter((t):t is {name:string;active:boolean;role:string}=>!!t&&t.active&&t.role==='teacher').map(t=>t.name);
 rules.midterm_max=Number(cycle.midterm_max||rules.midterm_max);
 const ranked=new Map(rankPupilReports(pupils.flatMap(pupil=>{const report=makePupilReport(pupil,cycle,m.data as TermMark[],rules);return report?[{pupil_id:pupil.id,report}]:[];}),pupils.length).map(row=>[row.pupil_id,row.report]));
 const feedback=new Map((f.data as {pupil_id:string;feedback:Record<string,string>}[]).map(row=>[row.pupil_id,row.feedback]));
 const snapshots=new Map((snaps.data as ReportSnapshot[]).map(s=>[s.pupil_id,s]));
 const chosen=only?pupils.filter(pupil=>pupil.id===only):pupils;
 if(only&&!chosen.length)notFound();
 const cards:{pupil:(typeof pupils)[number];report:PupilReport;published:boolean}[]=[],incomplete:SchoolPupil[]=[];
 for(const pupil of chosen){
  const snap=snapshots.get(pupil.id),draft=ranked.get(pupil.id);
  if(snap)cards.push({pupil,report:snap.payload,published:true});
  else if(draft)cards.push({pupil,report:{...draft,format:cycle.format,ca_parts:cycle.format==='ca3'?caParts(pupil.id):undefined,teacher_feedback:feedback.get(pupil.id)},published:false});
  else {
   incomplete.push(pupil);
   // Print entered marks as a clearly labelled draft. Synthetic zeroes are used only
   // to construct the sheet shape; incomplete subject totals and all class totals
   // are suppressed by the report renderer.
   const pupilMarks=(m.data as TermMark[]).filter(row=>row.pupil_id===pupil.id);
   const completeRows=cycle.subjects.map(subject=>{const row=pupilMarks.find(mark=>mark.subject===subject);return {cycle_id:cycle.id,pupil_id:pupil.id,subject,ca:row?.ca??0,exam:row?.exam??0,midterm:row?.midterm??0};});
   const base=makePupilReport(pupil,cycle,completeRows,rules);
   if(base){
    const missing=cycle.subjects.filter(subject=>{const row=pupilMarks.find(mark=>mark.subject===subject);return !row||(cycle.kind==='exam'?(row.exam==null||(cycle.assessment_mode!=='exam_only'&&row.ca==null)):row.midterm==null);});
    const completeSubjects=base.subjects.filter(subject=>!missing.includes(subject.subject));
    const partialRaw=cycle.kind==='midterm'
     ? completeSubjects.reduce((sum,subject)=>sum+Number(subject.midterm||0),0)
     : completeSubjects.reduce((sum,subject)=>sum+Number(subject.total||0),0);
    const partialMaximum=cycle.kind==='midterm'
     ? completeSubjects.length*Number(cycle.midterm_max||rules.midterm_max)
     : completeSubjects.length*100;
    const partialAverage=partialMaximum?Math.round(partialRaw/partialMaximum*10000)/100:0;
    const report={...base,incomplete:true,missing_subjects:missing,subjects:base.subjects.map(subject=>{const row=pupilMarks.find(mark=>mark.subject===subject.subject);return {...subject,ca:row?.ca??null,exam:row?.exam??null,midterm:row?.midterm??null};}),total:cycle.kind==='midterm'?base.total:partialRaw,maximum:cycle.kind==='midterm'?base.maximum:partialMaximum,average:partialAverage,raw_total:cycle.kind==='midterm'?partialRaw:undefined,raw_maximum:cycle.kind==='midterm'?partialMaximum:undefined,cohort_pupils:pupils.length,format:cycle.format,ca_parts:cycle.format==='ca3'?caParts(pupil.id):undefined,teacher_feedback:feedback.get(pupil.id)};
    cards.push({pupil,report,published:false});
   }
  }
 }
 // Subject averages and positions come from every complete report in the class, not just the pupils being downloaded.
 const classCards=pupils.flatMap(pupil=>{const snap=snapshots.get(pupil.id),draft=ranked.get(pupil.id),report=snap?.payload||draft;return report?[{pupil_id:pupil.id,report}]:[];});
 const stats=subjectClassStats(classCards);
 const ids=cards.map(card=>card.pupil.id);
 const [att,photos]=ids.length?await Promise.all([
  client.from('teamville_attendance').select('pupil_id,status').in('pupil_id',ids).eq('session',cycle.session).eq('term',cycle.term),
  client.from('teamville_pupil_photos').select('pupil_id').in('pupil_id',ids),
 ]):[{data:[],error:null},{data:[],error:null}];
 // Attendance and photos are optional on the sheet: a failed read shows "—" instead of breaking the download.
 const attendanceRows=(att.error?[]:att.data||[]) as {pupil_id:string;status:string}[];
 const withPhoto=new Set(((photos.error?[]:photos.data)||[]).map((row:{pupil_id:string})=>row.pupil_id));
 const label=cycle.kind==='exam'?'Final reports':'Midterm reports';
 const back=`/school/results?class=${encodeURIComponent(cycle.class_name)}&kind=${cycle.kind}${only?`&pupil=${only}`:''}`;
 return <main id="main-content" className="sp-main sp-print-document">
  <div className="sp-panel-heading sp-no-print">
   <div>
    <Link href={back} className="sp-back">← Academics & results</Link>
    <h1>{only&&chosen[0]?readablePupilName(chosen[0].name):`${cycle.class_name} · ${label}`}</h1>
   <p className="sp-small">{cards.length} {cards.length===1?'report':'reports'} · Term {cycle.term} · {cycle.session}{published?' · Published':' · Draft, not yet published to families'}</p>
   </div>
   {cards.length>0&&<SchoolPrintButton label={cards.length===1?'Download PDF / Print':`Download all ${cards.length} as PDF / Print`}/>}
  </div>
  {incomplete.length>0&&<p className="sp-review-note sp-no-print">{only?'This printable draft has missing marks. Blank entries remain blank; it is not an approved report.':`Incomplete draft cards are included for ${incomplete.length} pupil${incomplete.length===1?'':'s'}. Missing marks remain blank; these are not approved reports and cannot be published until complete.`}</p>}
  <div className="sp-report-pages">{cards.map(card=><div key={card.pupil.id} className="sp-report-page"><SchoolReportSheet report={card.report} published={card.published} pupilId={card.pupil.id} photo={withPhoto.has(card.pupil.id)} attendance={attendanceSummary(attendanceRows.filter(row=>row.pupil_id===card.pupil.id))} stats={stats} settings={settings} teachers={teachers} gender={card.pupil.gender}/></div>)}</div>
 </main>;
}
