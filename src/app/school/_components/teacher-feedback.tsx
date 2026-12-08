import {SchoolSubmit} from '@/components/school-submit';
import {saveTeacherFeedback} from '@/lib/teamville-school/result-actions';
import {affectiveTraits,psychomotorTraits} from '@/lib/teamville-school/report-template';
import {CommentField} from './report-entry';

const ratings = ['5', '4', '3', '2', '1'];
const traitGroups = [
 {title:'Affective domain',traits:affectiveTraits},
 {title:'Psychomotor domain',traits:psychomotorTraits},
] as const;

export function TeacherFeedbackFields({feedback = {},name}:{feedback?: Record<string,string>;name:string}) {
 return <>
  <div className="sp-feedback-ratings">
   {traitGroups.map(group=><section key={group.title} className="sp-feedback-domain"><h3>{group.title}</h3>{group.traits.map(trait=><fieldset key={trait}>
    <legend>{trait}</legend>
    <div className="sp-feedback-options">{ratings.map(rating=><label key={rating}><input type="radio" name={trait} value={rating} defaultChecked={feedback[trait]===rating}/><span>{rating}</span></label>)}</div>
    <label className="sp-feedback-clear"><input type="radio" name={trait} value="" defaultChecked={!feedback[trait]}/><span>Not rated</span></label>
   </fieldset>)}</section>)}
  </div>
  <div className="sp-feedback-note">
   <label className="sp-marks-field">
    Note to the family
    <textarea name="comment" rows={3} maxLength={500} defaultValue={feedback.comment ?? `A hard-working student: ${name.split(/\s+/)[0]}.`}
      placeholder="What is going well? What can the pupil work on next?"/>
   </label>
  </div>
 </>;
}

export function TeacherFeedbackEditor({cycle,pupil,name,kind,feedback,saved,template=false,suggestion}:{
 cycle:string;pupil:string;name:string;kind:'midterm'|'exam';feedback:Record<string,string>;saved:boolean;template?:boolean;suggestion?:string;
}) {
 return <section id="teacher-feedback" className="sp-feedback sp-no-print">
  <header className="sp-feedback-header">
   <h2>{template?'Class teacher’s comment':'Teacher comments'}</h2>
   <p>{name} · {kind === 'midterm' ? 'Midterm report' : 'Final report'}</p>
  </header>
  <form key={cycle + pupil + JSON.stringify(feedback)} action={saveTeacherFeedback}>
   <input name="cycle" type="hidden" value={cycle}/>
   <input name="pupil" type="hidden" value={pupil}/>
   {template
    ? <CommentField name="comment" label="Class teacher’s comment" defaultValue={feedback.comment} suggestion={suggestion}/>
    : <TeacherFeedbackFields feedback={feedback} name={name}/>}
   <div className="sp-feedback-save">
    <span role="status">{saved ? 'Draft comment saved' : ''}</span>
    <SchoolSubmit pendingLabel="Saving…">Save draft comment</SchoolSubmit>
   </div>
  </form>
 </section>;
}

export function TeacherFeedbackReport({feedback}:{feedback?:Record<string,string>}) {
 const traits=[...affectiveTraits,...psychomotorTraits];
 if (!feedback || ![...traits,'comment'].some(field => feedback[field])) return null;
 return <section className="sp-feedback-report">
  <h3>Class teacher’s report</h3>
  <dl>{traits.filter(trait => feedback[trait]).map(trait => (
   <div key={trait}><dt>{trait}</dt><dd>Rated {feedback[trait]} out of 5</dd></div>
  ))}</dl>
  {feedback.comment && <p><strong>Comment:</strong> {feedback.comment}</p>}
 </section>;
}
