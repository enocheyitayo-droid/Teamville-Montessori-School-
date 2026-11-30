import {createHash} from 'node:crypto';
import {TeacherFeedbackEditor} from '../_components/teacher-feedback';
import {ClassMarksEntry} from '../_components/class-marks-entry';
import {PublishedPupilReports} from '../_components/published-pupil-reports';
import {SchoolFormFeedback} from '@/components/school-form-feedback';
import {SchoolLink as Link} from '@/components/school-link';
import {notFound,redirect} from 'next/navigation';
import {requireSchoolAccount} from '@/lib/teamville-school/auth';
import {currentSchoolSession,schoolClassOptions,schoolPupilColumns,type SchoolPupil,readablePupilName} from '@/lib/teamville-school/model';
import {makePupilReport,rankPupilReports,type TermCycle,type TermMark,type TermRules,type ReportSnapshot} from '@/lib/teamville-school/term-results';
import {openTermResults,savePupilTermMarks,saveClassSubjectMarks,uploadClassTermMarks,submitTermResults,reopenTermResults,reviewTermResults,correctCycleSubjects} from '@/lib/teamville-school/result-actions';
import sourceSubjects from '@/lib/teamville-school/subject-reference.json';
import {PupilResultView} from '../_components/pupil-result-view';
import {ClassCaEntry,ClassRatings,CommentField} from '../_components/report-entry';
import {saveClassCaParts,saveClassRatings,saveHeadComment,fillHeadComments} from '@/lib/teamville-school/report-actions';
import {suggestComment} from '@/lib/teamville-school/report-template';
export default async function TermResults({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const {client,member}=await requireSchoolAccount(),q=await searchParams,staff=['admin','teacher'].includes(member.role),preview=q.preview==='teacher',admin=member.role==='admin'&&!preview;if(preview)redirect('/school');
 if(preview&&member.role!=='admin')notFound();
 if(!staff){
  if(member.role==='developer')redirect('/school/student');
  const linked=await client.from('teamville_pupils').select('id,name').order('name');if(linked.error)throw new Error('Unable to load linked pupil results.');
  return <main id="main-content" className="sp-main"><div className="sp-top"><div><span className="sp-eyebrow">School-approved results</span><h1>Your published report cards</h1><p>Choose a school year and term. Midterm and final reports stay separate.</p></div></div>{!linked.data.length&&<p className="sp-empty">No pupil has been linked to your account yet.</p>}{linked.data.map(p=><section key={p.id}><h2>{readablePupilName(p.name)}</h2><PublishedPupilReports id={p.id}/></section>)}</main>;
 }

 const [roster,cyclesResult,rulesResult]=await Promise.all([client.from('teamville_pupils').select(schoolPupilColumns).eq('enrolment_status','active').order('name'),client.from('teamville_term_cycles').select('*').eq('session',currentSchoolSession).eq('term',1),client.from('teamville_term_rules').select('*').eq('session',currentSchoolSession).eq('term',1).single()]);
 if(roster.error||cyclesResult.error||rulesResult.error)throw new Error('Unable to load Term 1 result sheets.');
 const all=roster.data as SchoolPupil[],cycles=cyclesResult.data as TermCycle[],rules=rulesResult.data as TermRules,chosen=cycles.find(c=>c.id===q.cycle),classes=schoolClassOptions.filter(c=>all.some(p=>p.current_class===c)),className=chosen?.class_name||(classes.includes(q.class||'')?q.class!:classes[0]||''),kind=chosen?.kind||(q.kind==='exam'?'exam':'midterm'),cycle=chosen||cycles.find(c=>c.class_name===className&&c.kind===kind),pupils=all.filter(p=>p.current_class===className),pupil=pupils.find(p=>p.id===q.pupil)||pupils[0];
 if(cycle)rules.midterm_max=Number(cycle.midterm_max||rules.midterm_max);
 const marksResult=cycle?await client.from('teamville_term_marks').select('*').eq('cycle_id',cycle.id):{data:[],error:null};if(marksResult.error)throw new Error('Unable to load class marks.');const marks=marksResult.data as TermMark[];
 const ranked=cycle?rankPupilReports(pupils.flatMap(p=>{const report=makePupilReport(p,cycle,marks,rules);return report?[{pupil_id:p.id,report}]:[];}),pupils.length):[],draft=ranked.find(r=>r.pupil_id===pupil?.id)?.report;
 const snaps=cycle?.current_run?await client.from('teamville_report_snapshots').select('*').eq('run_id',cycle.current_run):{data:[],error:null};if(snaps.error)throw new Error('Unable to load published versions.');const published=(snaps.data as ReportSnapshot[]).find(s=>s.pupil_id===pupil?.id),editable=!preview&&cycle&&['draft','returned'].includes(cycle.state),subjectDefaults=(sourceSubjects as Record<string,string[]>)[className.toUpperCase()]||[];
 // Template sheets (CA1+CA2+CA3 /30, Exam /70): the final report reads the CA breakdown from the paired midterm sheet.
 const template=cycle?.format==='ca3',pairedMid=cycle?.kind==='exam'?cycles.find(c=>c.class_name===cycle.class_name&&c.kind==='midterm'):undefined;
 const [feedbackAll,midMarks]=await Promise.all([
  cycle?client.from('teamville_report_feedback').select('pupil_id,feedback').eq('cycle_id',cycle.id):Promise.resolve({data:[],error:null}),
  template&&pairedMid?client.from('teamville_term_marks').select('pupil_id,subject,ca1,ca2,ca3').eq('cycle_id',pairedMid.id):Promise.resolve({data:[],error:null}),
 ]);
 if (feedbackAll.error||midMarks.error) throw new Error('Unable to load teacher comments.');
 const feedbackBy=Object.fromEntries((feedbackAll.data as {pupil_id:string;feedback:Record<string,string>}[]).map(f=>[f.pupil_id,f.feedback]));
 const feedbackResult={data:pupil&&feedbackBy[pupil.id]?{feedback:feedbackBy[pupil.id]}:null};
 const partsSource=(cycle?.kind==='exam'?midMarks.data:marks) as {pupil_id:string;subject:string;ca1?:number|null;ca2?:number|null;ca3?:number|null}[];
 const caParts=(id:string)=>Object.fromEntries(partsSource.filter(m=>m.pupil_id===id).map(m=>[m.subject,{ca1:m.ca1??null,ca2:m.ca2??null,ca3:m.ca3??null}]));
 const classList=pupils.map(p=>({id:p.id,name:readablePupilName(p.name)}));
 const headSuggestions=admin&&cycle&&template?ranked.filter(r=>!feedbackBy[r.pupil_id]?.head_comment).map(r=>({pupil:r.pupil_id,comment:suggestComment(r.report,'head')})):[];
 const base=`/school/results?class=${encodeURIComponent(className)}${preview?'&preview=teacher':''}`;
 return <main id="main-content" className="sp-main"><div className="sp-top"><div><span className="sp-eyebrow">Academics & results · Term 1 · {currentSchoolSession}</span><h1>Academics & results</h1><p>Enter scores by subject, add comments for each pupil, then submit the class for approval.</p></div></div>
 {preview&&<p className="sp-preview-note">Teacher preview · read-only. Your administrator account stays unchanged. Teachers can enter their own class marks and submit them for school approval.</p>}{q.saved&&<p role="status" className="sp-success">Results saved. Only approved, published versions are visible to families.</p>}{q.error&&<p role="alert" className="sp-alert">Unable to save. Check that scores are within the limits and the sheet hasn’t been submitted. Final reports can only be published after the midterm report.</p>}
 <form method="get" className="sp-class-selector">{preview&&<input type="hidden" name="preview" value="teacher"/>}<input type="hidden" name="kind" value={kind}/><label>Class<select name="class" defaultValue={className}>{classes.map(c=><option key={c}>{c}</option>)}</select></label><button className="sp-button sp-secondary">Open class</button></form>
 <nav className="sp-module-tabs" aria-label="Result type"><Link aria-current={kind==='midterm'?'page':undefined} href={`${base}&kind=midterm`}>Midterm results</Link><Link aria-current={kind==='exam'?'page':undefined} href={`${base}&kind=exam`}>Final / examination results</Link><Link href="/school/grading">Approved grading rules</Link></nav>
 {editable && cycle && template && cycle.kind==='midterm' && (
   <ClassCaEntry key={`${cycle.id}:${q.subject ?? ''}:${q.entrySaved ?? ''}:${createHash('sha256').update(JSON.stringify(marks)).digest('hex')}`}
     cycle={cycle.id} subjects={cycle.subjects} pupils={classList} marks={marks} initialSubject={q.subject}
     save={saveClassCaParts} saved={q.entrySaved === '1'} />
 )}
 {editable && cycle && !(template && cycle.kind==='midterm') && (
   <ClassMarksEntry key={`${cycle.id}:${q.subject ?? ''}:${q.entrySaved ?? ''}:${createHash('sha256').update(JSON.stringify(marks)).digest('hex')}`}
     cycle={cycle.id} kind={cycle.kind} subjects={cycle.subjects}
     pupils={pupils.map(p => ({id: p.id, name: readablePupilName(p.name)}))}
     marks={marks} maximum={cycle.kind === 'exam' ? rules.exam_max : rules.midterm_max}
     caMaximum={rules.ca_max} initialSubject={q.subject} save={saveClassSubjectMarks}
     saved={q.entrySaved === '1'} />
 )}
 <PupilResultView pupils={all} pupil={pupil} cycle={cycle} marks={marks} rules={rules} kind={kind} preview={preview} published={published} draft={draft ? {...draft, format: cycle?.format, ca_parts: pupil ? caParts(pupil.id) : undefined, teacher_feedback: feedbackResult.data?.feedback} : undefined}/>
 {editable && cycle && template && cycle.kind==='exam' && (
  <ClassRatings key={`${cycle.id}:${q.trait ?? ''}:${q.ratingsSaved ?? ''}:${createHash('sha256').update(JSON.stringify(feedbackBy)).digest('hex')}`}
   cycle={cycle.id} pupils={classList} feedback={feedbackBy} initialTrait={q.trait} save={saveClassRatings} saved={q.ratingsSaved === '1'} />
 )}
 {editable && cycle && pupil && (
  <TeacherFeedbackEditor cycle={cycle.id} pupil={pupil.id} name={readablePupilName(pupil.name)}
   kind={cycle.kind} feedback={feedbackResult.data?.feedback ?? {}} saved={q.feedbackSaved === '1'}
   template={template} suggestion={template && draft ? suggestComment(draft, 'teacher') : undefined} />
 )}
 {admin && cycle && template && pupil && cycle.state!=='published' && (
  <section id="head-comment" className="sp-feedback sp-no-print">
   <header className="sp-feedback-header"><h2>Head of school’s comment</h2><p>{readablePupilName(pupil.name)} · {cycle.kind === 'midterm' ? 'Midterm report' : 'Final report'}</p></header>
   {q.headSaved==='1'&&<p role="status" className="sp-success">Comment saved.</p>}
   {q.headFilled&&<p role="status" className="sp-success">Suggested comments added for {q.headFilled} pupils. You can edit any of them.</p>}
   <form key={`${pupil.id}:${feedbackBy[pupil.id]?.head_comment ?? ''}`} action={saveHeadComment}>
    <input type="hidden" name="cycle" value={cycle.id}/><input type="hidden" name="pupil" value={pupil.id}/>
    <CommentField name="head_comment" label="Comment on the report card" defaultValue={feedbackBy[pupil.id]?.head_comment} suggestion={draft ? suggestComment(draft, 'head') : undefined}/>
    <div className="sp-feedback-save"><span/><button className="sp-button">Save comment</button></div>
   </form>
   {headSuggestions.length>0&&<form action={fillHeadComments} className="sp-inline-form">
    <input type="hidden" name="cycle" value={cycle.id}/><input type="hidden" name="suggestions" value={JSON.stringify(headSuggestions)}/>
    <p className="sp-small">{headSuggestions.length} {headSuggestions.length===1?'pupil has':'pupils have'} complete marks but no head of school comment yet.</p>
    <button className="sp-button sp-secondary">Add suggested comments for all {headSuggestions.length}</button>
   </form>}
  </section>
 )}
 <div className="sp-no-print">
 {!cycle?<section className="sp-panel"><h2>Open the {kind==='exam'?'examination':'midterm'} class sheet</h2><p className="sp-small">Confirm the subject list for {className}. The starting names come from that class’s official previous-year exports. Add or correct subjects before opening the sheet; all listed subjects are required for a complete report and a class position.</p><form action={openTermResults} className="sp-form"><SchoolFormFeedback/><fieldset disabled={preview} className="sp-plain-fieldset sp-form-fields"><input type="hidden" name="class" value={className}/><input type="hidden" name="kind" value={kind}/><label>Subjects — one per line<textarea name="subjects" rows={Math.min(12,Math.max(5,subjectDefaults.length))} defaultValue={subjectDefaults.join('\n')} required/></label><p className="sp-small">CA1 + CA2 + CA3 (each out of 10) = CA out of {rules.ca_max}, then Exam out of {rules.exam_max}. Both report sheets share the same subjects.</p><p className="sp-small">{kind==='exam'?`CA /${rules.ca_max} + Exam /${rules.exam_max} = Total /100`:`CA1 + CA2 + CA3 = CA /${rules.ca_max}, with a separate midterm report`}. A ≥80 · B ≥70 · C ≥60 · D ≥50 · E below 50.</p><button className="sp-button" disabled={preview||!className}>Open class result sheet</button></fieldset></form></section>:<>
 <section className="sp-panel sp-no-print"><div className="sp-panel-heading"><div><h2>{className} · {kind==='exam'?'Examination':'Midterm'} results</h2><p className="sp-small">{ranked.length} of {pupils.length} pupils have complete marks across {cycle.subjects.length} subjects.</p></div><span className="sp-badge">{cycle.state}</span></div>{cycle.kind==='exam'&&<p className="sp-small">The CA column is the CA1 + CA2 + CA3 total (out of {rules.ca_max}) from the midterm sheet. Publish the midterm report before approving the final report.</p>}{cycle.review_note&&<p className="sp-review-note">School review: {cycle.review_note}</p>}
 <div className="sp-downloads sp-no-print">{!(template&&kind==='midterm')&&<a className="sp-button sp-secondary" href={`/school/results/csv?cycle=${cycle.id}&mode=template`}>Download class CSV template</a>}<a className="sp-button sp-secondary" href={`/school/results/csv?cycle=${cycle.id}`}>Download entered marks CSV</a><Link className="sp-button sp-secondary" href={`/school/results/sheet?cycle=${cycle.id}`}>Print class score sheet</Link><Link className="sp-button sp-secondary" href={`/school/positions?cycle=${cycle.id}`}>View published positions</Link><Link className="sp-button sp-secondary" href={`/school/results/reports?cycle=${cycle.id}`}>Download all pupil reports (PDF)</Link></div>
 {!(template&&kind==='midterm')&&<details className="sp-upload-panel sp-no-print"><summary>Upload marks from a CSV spreadsheet</summary><p className="sp-small">Download the class template, fill in the {kind==='exam'?`exam scores (0–${rules.exam_max})`:`midterm scores (0–${rules.midterm_max})`}, then choose the file. Keep the pupil IDs and subjects as they are. Blank cells are skipped, and the upload saves as a draft.</p><form id="upload-marks" action={uploadClassTermMarks} className="sp-form"><SchoolFormFeedback/><input type="hidden" name="cycle" value={cycle.id}/>{kind==='exam'?<label>Which marks are you uploading?<select name="component" defaultValue="exam" disabled={!editable}><option value="ca">Correct linked CA · /{rules.ca_max} · also updates midterm</option><option value="exam">Exam only · out of {rules.exam_max} · keep existing CA marks</option><option value="both">Both CA and exam · replace both columns</option></select></label>:<input type="hidden" name="component" value="midterm"/>}<label>Class CSV file<input type="file" name="file" accept=".csv,text/csv" required disabled={!editable}/></label><button className="sp-button" disabled={!editable}>Upload and save draft marks</button></form></details>}
 {!preview&&['submitted','published'].includes(cycle.state)&&<form action={reopenTermResults} className="sp-form sp-review-form"><SchoolFormFeedback/><input type="hidden" name="cycle" value={cycle.id}/><h3>Correct marks</h3><p className="sp-small">Reopen this sheet to edit or upload corrections. Families keep the last approved download while the new version is checked. CA corrections also update the linked report’s working marks.</p><label>Reason for correction<input name="note" minLength={3} maxLength={2000} required/></label><button className="sp-button sp-secondary">Reopen for corrections</button></form>}{editable&&<form action={submitTermResults} className="sp-inline-form sp-no-print"><SchoolFormFeedback/><input type="hidden" name="cycle" value={cycle.id}/><p className="sp-small">After checking the class sheet, submit it to the administrator. Submitted marks cannot be edited until returned.</p><button className="sp-button">Submit class results for approval</button></form>}
 {admin&&['submitted','published'].includes(cycle.state)&&<form action={reviewTermResults} className="sp-form sp-review-form sp-no-print"><SchoolFormFeedback/><input type="hidden" name="cycle" value={cycle.id}/><h3>Administrator review</h3><label>Feedback or correction reason<input name="note" maxLength={2000} placeholder="Required when returning results"/></label>{cycle.state==='submitted'&&<label className="sp-check"><input type="checkbox" name="checked" value="yes"/>I checked the subject list and marks. Publish the {ranked.length} complete reports; incomplete pupils stay unpublished.</label>}<div className="sp-downloads">{cycle.state==='submitted'&&<button name="decision" value="publish" className="sp-button">Approve & publish complete reports</button>}<button name="decision" value="return" className="sp-button sp-secondary">Return for correction</button></div></form>}
 </section>
 {admin&&<details className="sp-panel sp-no-print"><summary>Correct the class subject list</summary><p className="sp-small">Changing subjects updates both linked sheets, returns them for correction and withdraws their current family publications. Previous published snapshots are retained. Existing source marks are kept; new or renamed subjects need marks before re-publication.</p><form action={correctCycleSubjects} className="sp-form"><SchoolFormFeedback/><input name="cycle" value={cycle.id} type="hidden"/><label>Subjects — one per line<textarea name="subjects" defaultValue={cycle.subjects.join('\n')} rows={8} required/></label><label>Reason for correction<input name="note" minLength={3} maxLength={2000} required/></label><button className="sp-button sp-secondary">Update subjects and return sheet</button></form></details>}
 {pupil&&!(template&&kind==='midterm')&&<details className="sp-panel sp-no-print"><summary>Enter or edit this pupil’s marks</summary><form action={savePupilTermMarks} className="sp-no-print"><SchoolFormFeedback/><fieldset className="sp-plain-fieldset" disabled={!editable}><input type="hidden" name="cycle" value={cycle.id}/><input type="hidden" name="pupil" value={pupil.id}/><div className="sp-table-wrap"><table className="sp-table"><thead><tr><th>Subject</th>{kind==='exam'?<><th>CA / {rules.ca_max}</th><th>Exam / {rules.exam_max}</th></>:<th>Midterm / {rules.midterm_max}</th>}</tr></thead><tbody>{cycle.subjects.map((subject,i)=>{const m=marks.find(m=>m.pupil_id===pupil.id&&m.subject===subject);return <tr key={`${pupil.id}-${subject}-${m?.ca}-${m?.exam}-${m?.midterm}`}><td>{subject}<input name="subject" value={subject} type="hidden"/></td>{kind==='exam'?<><td><input aria-label={`${subject} CA`} className="sp-score-input" name={`ca_${i}`} type="number" min="0" max={rules.ca_max} step="0.01" defaultValue={m?.ca??''}/></td><td><input aria-label={`${subject} exam`} className="sp-score-input" name={`exam_${i}`} type="number" min="0" max={rules.exam_max} step="0.01" defaultValue={m?.exam??''}/></td></>:<td><input aria-label={`${subject} midterm`} className="sp-score-input" name={`midterm_${i}`} type="number" min="0" max={rules.midterm_max} step="0.01" defaultValue={m?.midterm??''}/></td>}</tr>;})}</tbody></table></div><button className="sp-button sp-form-save">Save this pupil’s marks</button></fieldset></form></details>}
 </>}
 </div>
 </main>;
}
