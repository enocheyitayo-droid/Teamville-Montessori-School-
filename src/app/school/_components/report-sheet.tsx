import Image from 'next/image';
import {readablePupilName} from '@/lib/teamville-school/model';
import type {PupilReport} from '@/lib/teamville-school/term-results';
import {gradeRemark,type AttendanceSummary,type SubjectStats} from '@/lib/teamville-school/report-extras';
import {affectiveTraits,psychomotorTraits} from '@/lib/teamville-school/report-template';

export type ReportSettings = {head_name?: string | null; term_end?: string | null; next_term?: string | null};
const termNames = ['', 'FIRST', 'SECOND', 'THIRD'];
const dash = '—';
const num = (n: number | null | undefined, digits = 1) => n == null || !Number.isFinite(Number(n)) ? '' : Number(n).toFixed(digits).replace(/\.0+$/, '');
const pct = (part: number, whole: number) => whole ? `${(part / whole * 100).toFixed(0)}%` : '0%';
const ordinal = (n?: number) => {if (!n) return ''; const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]);};
const remarkCode: Record<string, string> = {Excellent: 'E', 'Very Good': 'VG', Good: 'G', Fair: 'F', Poor: 'P'};
const date = (d?: string | null) => d ? new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'}).format(new Date(`${d}T00:00:00Z`)) : '';

/** Pupil report card in the school's template (A4, one page). Older reports keep their own columns. */
export function SchoolReportSheet({report: r, published, pupilId, photo = false, attendance = null, stats, settings, teachers, gender}: {
 report: PupilReport; published: boolean; pupilId: string; photo?: boolean; attendance?: AttendanceSummary;
 stats?: SubjectStats; settings?: ReportSettings | null; teachers?: string[]; gender?: string | null;
}) {
 const mid = r.kind === 'midterm', examOnly = r.assessment_mode === 'exam_only', template = r.format === 'ca3' && !examOnly, fb = r.teacher_feedback || {};
 const total = mid ? (r.raw_total ?? r.subjects.reduce((n, s) => n + Number(s.midterm), 0)) : r.total;
 const obtainable = mid ? (r.raw_maximum ?? r.subjects.length * r.midterm_max) : r.maximum;
 const bands = [...r.bands].sort((a, b) => Number(b.min) - Number(a.min));
 // Subject class average and position: saved in published reports, calculated for drafts.
 const stat = (subject: string) => r.subject_stats?.[subject] ?? (stats?.get(subject) ? {average: stats.get(subject)!.average, position: stats.get(subject)!.positions.get(pupilId)} : undefined);
 const showStats = !!(r.subject_stats || stats);
 const classTeachers = (r.class_teachers?.length ? r.class_teachers : teachers) || [];
 const missingSubjects = new Set(r.missing_subjects || []);
 const scoredSubjects = r.subjects.length - missingSubjects.size;
 const headName = settings?.head_name || 'Mrs Eleshinla Titilope';
 const firstTermDates = r.session === '2026/2027' && r.term === 1;
 const headComment = r.hos_comment || fb.head_comment || `An impressive result. Keep shining like a star, ${readablePupilName(r.pupil_name)}.`;
 return <article className="rc">
  <header className="rc-head">
   <Image src="/brand/teamville-logo.png" alt="Teamville Montessori School crest" width={92} height={92}/>
   <div>
    <h2>TEAMVILLE MONTESSORI SCHOOL</h2>
    <p><strong>Address:</strong> 16 University Crescent, Bodija, Ibadan, Oyo State</p>
    <p><strong>Motto:</strong> …raising a total CHILD</p>
    <p><strong>Website:</strong> teamvillemontessorischool.com · <strong>Email:</strong> teamville01montessori@gmail.com · <strong>Tel:</strong> 0803 854 8782</p>
   </div>
   {/* eslint-disable-next-line @next/next/no-img-element -- private, session-protected photo route */}
   {photo ? <img className="rc-photo" src={`/school/pupils/${pupilId}/photo`} alt={`Passport photograph of ${readablePupilName(r.pupil_name)}`}/> : <div className="rc-photo rc-photo-empty">Passport</div>}
  </header>
  <h3 className="rc-banner">{termNames[r.term] || ''} TERM PERFORMANCE REPORT</h3>
  {!published && <p className="rc-draft">{r.incomplete ? 'INCOMPLETE DRAFT · missing marks shown blank · not for publication' : 'Draft · not yet approved by the school'}</p>}
  <div className="rc-boxes">
   <section><h4>Student profile</h4><dl>
    <div><dt>Name:</dt><dd>{readablePupilName(r.pupil_name)}</dd></div>
    <div><dt>Class:</dt><dd>{r.class_name}</dd></div>
    {gender && <div><dt>Gender:</dt><dd>{gender}</dd></div>}
    <div><dt>Admission no.:</dt><dd>{r.admission_number || dash}</dd></div>
    <div><dt>Session:</dt><dd>{r.session}</dd></div>
   </dl></section>
   <section className="rc-overview"><h4>Attendance and result summary</h4><div className="rc-overview-grid">
    <dl><div><dt>No. of times school opened:</dt><dd>{attendance ? `${attendance.opened} · 100%` : dash}</dd></div><div><dt>No. of times present:</dt><dd>{attendance ? `${attendance.present} · ${pct(attendance.present, attendance.opened)}` : dash}</dd></div><div><dt>No. of times absent:</dt><dd>{attendance ? `${attendance.absent} · ${pct(attendance.absent, attendance.opened)}` : dash}</dd></div></dl>
    <dl>
     <div><dt>{r.incomplete?'Score for complete subjects':'Total score'}:</dt><dd>{r.incomplete&&!scoredSubjects?dash:num(total,2)}</dd></div>
     <div><dt>{r.incomplete?'Possible for complete subjects':'Total obtainable'}:</dt><dd>{r.incomplete&&!scoredSubjects?dash:obtainable}</dd></div>
     <div><dt>{r.incomplete?'Partial percentage':'Total percentage'}:</dt><dd>{r.incomplete&&!scoredSubjects?dash:`${num(r.average,2)}%`}</dd></div>
     <div><dt>Overall remark:</dt><dd>{r.incomplete?'Incomplete':`${r.grade} · ${gradeRemark(r.grade,r.bands)}`}</dd></div>
     <div><dt>No. in class:</dt><dd>{r.cohort_pupils ?? r.ranked_pupils ?? dash}</dd></div>
     <div><dt>Position in class:</dt><dd>{r.incomplete?dash:r.position?ordinal(r.position):dash}{!r.incomplete&&r.provisional?' (provisional)':''}</dd></div>
    </dl>
   </div></section>
  </div>
  <div className="rc-performance">
  <table className="rc-table">
   <thead>
    <tr><th>COGNITIVE DOMAIN</th>
     {template ? <><th>(CA1)</th><th>(CA2)</th><th>(CA3)</th><th>CA SUM</th></> : !examOnly && <th>CA</th>}
     {mid ? <th>Score</th> : <><th>Exam</th><th>SUM</th>{!examOnly && <><th>Last Cum.</th><th>Cum AVG</th></>}</>}
     {showStats && <th>Class AVG</th>}<th>Gr.</th>{showStats && <th>Po.</th>}<th>Re.</th></tr>
    <tr className="rc-max"><th>Subject/Obtainable</th>
     {template ? <><th>(10)</th><th>(10)</th><th>(10)</th><th>({r.ca_max})</th></> : !examOnly && <th>({mid ? r.midterm_max : r.ca_max})</th>}
     {mid ? <th>({r.midterm_max})</th> : <><th>({r.exam_max})</th><th>(100)</th>{!examOnly && <><th>(100)</th><th>(100)</th></>}</>}
     {showStats && <th/>}<th/>{showStats && <th/>}<th/></tr>
   </thead>
   <tbody>{r.subjects.map(s => {
    const parts = r.ca_parts?.[s.subject], st = stat(s.subject), ca = mid ? s.midterm : s.ca;
    const subjectIncomplete = r.incomplete && missingSubjects.has(s.subject);
    return <tr key={s.subject}>
     <td>{s.subject}</td>
     {template ? <><td>{num(parts?.ca1)}</td><td>{num(parts?.ca2)}</td><td>{num(parts?.ca3)}</td><td className="rc-strong">{num(ca)}</td></> : !examOnly && <td>{num(ca)}</td>}
     {mid ? <td>{missingSubjects.has(s.subject) ? '' : num(s.midterm)}</td> : <><td>{num(s.exam)}</td><td className="rc-strong">{subjectIncomplete ? '' : num(s.total)}</td>{!examOnly && <><td>{r.term > 1 ? '' : dash}</td><td>{subjectIncomplete ? '' : num(s.total)}</td></>}</>}
     {showStats && <td>{num(st?.average)}</td>}
     <td>{subjectIncomplete ? '' : s.grade}</td>
     {showStats && <td>{ordinal(st?.position)}</td>}
     <td>{subjectIncomplete ? '' : remarkCode[gradeRemark(s.grade, r.bands)] ?? ''}</td>
    </tr>;
   })}</tbody>
  </table>
  <div className="rc-domains">
   <TraitTable title="Affective domain" traits={affectiveTraits} fb={fb}/>
   <TraitTable title="Psychomotor domain" traits={psychomotorTraits} fb={fb}/>
  </div>
  </div>
  <p className="rc-key"><strong>Grade:</strong> {bands.map((b, i) => `${b.grade} as ${gradeRemark(b.grade, r.bands)} (${i ? `${b.min}–${Number(bands[i - 1].min) - 0.01}` : `${b.min}–100`})`).join(', ')}</p>
  <p className="rc-key"><strong>Remark:</strong> Excellent (E), Very Good (VG), Good (G), Fair (F), or Poor (P)</p>
  <div className="rc-sign">
   <section>
    <p><strong>Class Teacher’s Name:</strong> {classTeachers.join(', ')}</p>
    <p><strong>Class Teacher’s Comment:</strong> {fb.comment || ''}</p>
    <p className="rc-line"><strong>Class Teacher’s Signature:</strong></p>
    <p><strong>Next Term Begins:</strong> {date(settings?.next_term||(firstTermDates?'2027-01-04':null))}</p>
   </section>
   <section>
    <p><strong>Head of School’s Name:</strong> {headName}</p>
    <p><strong>Head of School’s Comment:</strong> {headComment}</p>
    <p className="rc-line"><strong>Head of School’s Signature:</strong></p>
    <p><strong>End of Term:</strong> {date(settings?.term_end||(firstTermDates?'2026-12-10':null))}</p>
   </section>
  </div>
  <p className="rc-end">— End of Report —</p>
 </article>;
}

function TraitTable({title, traits, fb}: {title: string; traits: readonly string[]; fb: Record<string, string>}) {
 return <section className="rc-domain">
  <h4>{title}</h4>
  <table><thead><tr><th>Trait</th>{['5', '4', '3', '2', '1'].map(v => <th key={v}>{v}</th>)}</tr></thead>
   <tbody>{traits.map(t => <tr key={t}><td>{t}</td>{['5', '4', '3', '2', '1'].map(v => <td key={v}>{fb[t] === v ? '✓' : ''}</td>)}</tr>)}</tbody></table>
 </section>;
}
