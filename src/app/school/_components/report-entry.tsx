'use client';

import {useState} from 'react';
import {SchoolSubmit} from '@/components/school-submit';
import {affectiveTraits,psychomotorTraits} from '@/lib/teamville-school/report-template';

type Pupil = {id: string; name: string};
type Parts = {pupil_id: string; subject: string; ca1?: number | null; ca2?: number | null; ca3?: number | null};
const cell = (v: number | null | undefined) => (v == null ? '' : String(v));

/** Midterm sheet in the school template: CA1, CA2 and CA3 (each out of 10) per pupil, one subject at a time. */
export function ClassCaEntry({cycle, subjects, pupils, marks, initialSubject, save, saved}: {
 cycle: string; subjects: string[]; pupils: Pupil[]; marks: Parts[]; initialSubject?: string;
 save: (form: FormData) => void | Promise<void>; saved?: boolean;
}) {
 const [subject, setSubject] = useState(initialSubject && subjects.includes(initialSubject) ? initialSubject : subjects[0]);
 const [edits, setEdits] = useState<Record<string, string>>({});
 const [query, setQuery] = useState('');
 const bySubject = new Map(marks.filter(m => m.subject === subject).map(m => [m.pupil_id, m]));
 const original = (id: string, part: 'ca1' | 'ca2' | 'ca3') => cell(bySubject.get(id)?.[part]);
 const value = (id: string, part: 'ca1' | 'ca2' | 'ca3') => edits[`${part}_${id}`] ?? original(id, part);
 const changed = pupils.filter(({id}) => (['ca1', 'ca2', 'ca3'] as const).some(p => edits[`${p}_${id}`] !== undefined && edits[`${p}_${id}`] !== original(id, p)));
 const complete = pupils.filter(({id}) => (['ca1', 'ca2', 'ca3'] as const).every(p => original(id, p) !== '')).length;
 const visible = new Set(pupils.filter(({name}) => name.toLowerCase().includes(query.trim().toLowerCase())).map(p => p.id));
 return <section id="enter-marks" className="sp-panel sp-no-print sp-class-marks">
  <h2>Enter CA scores</h2>
  <p>Choose a subject, then enter CA1, CA2 and CA3 for each pupil, each out of 10. The total (out of 30) is carried to the final report.</p>
  {saved && <p role="status" className="sp-success">CA scores saved.</p>}
  <label className="sp-marks-field">Subject
   <select value={subject} onChange={e => {if (changed.length && !window.confirm('Switch subjects and discard the unsaved scores?')) return; setSubject(e.target.value); setEdits({});}}>
    {subjects.map(s => <option key={s}>{s}</option>)}
   </select>
  </label>
  <label className="sp-marks-field">Find a pupil<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name"/></label>
  <p className="sp-small">{complete} of {pupils.length} pupils have all three CA scores for {subject}.</p>
  <form action={save}>
   <input type="hidden" name="cycle" value={cycle}/><input type="hidden" name="subject" value={subject}/>
   <div className="sp-marks-list">
    {pupils.map(({id, name}) => {
     const parts = (['ca1', 'ca2', 'ca3'] as const).map(p => value(id, p));
     const total = parts.every(v => v !== '' && !Number.isNaN(Number(v))) ? parts.reduce((n, v) => n + Number(v), 0) : null;
     const send = changed.some(p => p.id === id);
     return <div key={id} className="sp-ca-row" hidden={!visible.has(id)}>
      <strong>{name}</strong>
      <div className="sp-ca-inputs">
       {(['ca1', 'ca2', 'ca3'] as const).map((p, i) => <label key={p}><span>CA{i + 1}</span>
        <input aria-label={`${name} CA${i + 1}`} name={send ? `${p}_${id}` : undefined} type="number" inputMode="decimal" enterKeyHint="next" min={0} max={10} step="0.5"
         value={value(id, p)} onChange={e => setEdits(prev => ({...prev, [`${p}_${id}`]: e.target.value}))}/></label>)}
       <span className="sp-ca-total" aria-label={`${name} CA total`}>{total == null ? '—' : `${total}`}<small>/30</small></span>
      </div>
     </div>;
    })}
   </div>
   <div className="sp-marks-save">
    <span aria-live="polite">{changed.length} {changed.length === 1 ? 'pupil' : 'pupils'} to save</span>
    <SchoolSubmit disabled={!changed.length} pendingLabel="Saving…">Save CA scores</SchoolSubmit>
   </div>
  </form>
 </section>;
}

/** Affective and psychomotor ratings, one trait for the whole class: 5 (excellent) to 1. */
export function ClassRatings({cycle, pupils, feedback, initialTrait, save, saved}: {
 cycle: string; pupils: Pupil[]; feedback: Record<string, Record<string, string>>; initialTrait?: string;
 save: (form: FormData) => void | Promise<void>; saved?: boolean;
}) {
 const traits = [...affectiveTraits, ...psychomotorTraits] as string[];
 const [trait, setTrait] = useState(initialTrait && traits.includes(initialTrait) ? initialTrait : traits[0]);
 const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(pupils.map(p => [p.id, feedback[p.id]?.[trait] ?? ''])));
 const pick = (t: string) => {setTrait(t); setValues(Object.fromEntries(pupils.map(p => [p.id, feedback[p.id]?.[t] ?? ''])));};
 const done = traits.filter(t => pupils.every(p => feedback[p.id]?.[t])).length;
 return <section id="ratings" className="sp-panel sp-no-print">
  <h2>Affective &amp; psychomotor ratings</h2>
  <p>Choose a trait and tap a rating for each pupil: <strong>5</strong> excellent … <strong>1</strong> poor. {done} of {traits.length} traits complete for the class.</p>
  {saved && <p role="status" className="sp-success">Ratings saved.</p>}
  <label className="sp-marks-field">Trait
   <select value={trait} onChange={e => pick(e.target.value)}>
    <optgroup label="Affective">{affectiveTraits.map(t => <option key={t}>{t}</option>)}</optgroup>
    <optgroup label="Psychomotor">{psychomotorTraits.map(t => <option key={t}>{t}</option>)}</optgroup>
   </select>
  </label>
  <div className="sp-rate-all"><span>Set everyone to</span>{['5', '4', '3', '2', '1'].map(v => <button type="button" key={v} className="sp-button sp-secondary" onClick={() => setValues(Object.fromEntries(pupils.map(p => [p.id, v])))}>{v}</button>)}</div>
  <form action={save}>
   <input type="hidden" name="cycle" value={cycle}/><input type="hidden" name="trait" value={trait}/>
   <div className="sp-rate-list">{pupils.map(p => <fieldset key={p.id} className="sp-rate-row">
    <legend>{p.name}</legend>
    <input type="hidden" name={`rate_${p.id}`} value={values[p.id] ?? ''}/>
    <div className="sp-rate-buttons">{['5', '4', '3', '2', '1'].map(v => <button type="button" key={v} aria-pressed={values[p.id] === v} onClick={() => setValues(prev => ({...prev, [p.id]: v}))}>{v}</button>)}</div>
   </fieldset>)}</div>
   <div className="sp-marks-save"><span>{trait}</span><SchoolSubmit pendingLabel="Saving…">Save {trait.toLowerCase()} ratings</SchoolSubmit></div>
  </form>
 </section>;
}

/** Comment box with a one-tap suggested comment that staff can edit. */
export function CommentField({name, label, defaultValue, suggestion}: {name: string; label: string; defaultValue?: string; suggestion?: string}) {
 const [value, setValue] = useState(defaultValue ?? '');
 return <div className="sp-feedback-note">
  <label className="sp-marks-field">{label}
   <textarea name={name} rows={3} maxLength={500} value={value} onChange={e => setValue(e.target.value)} placeholder="Write a short comment for the report card"/>
  </label>
  {suggestion && <button type="button" className="sp-button sp-secondary" onClick={() => setValue(suggestion)}>Use suggested comment</button>}
  {suggestion && <p className="sp-small">Suggestion: {suggestion}</p>}
 </div>;
}
