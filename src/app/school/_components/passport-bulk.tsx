'use client';

import {useMemo, useState} from 'react';
import {unzipSync} from 'fflate';
import {matchPhoto, type MatchPupil} from '@/lib/teamville-school/passport-match';

type Item = {key: string; name: string; file: File; preview: string; pupilId: string; note: string; status: 'ready' | 'uploading' | 'done' | 'failed' | 'skipped'; message?: string};
const imageType = (name: string) => /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
const isImage = (name: string) => /\.(jpe?g|png|webp)$/i.test(name) && !/(^|\/)(__MACOSX|\.)/.test(name);
const pretty = (name: string) => name.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();

/** Shrink large camera photos on the device before upload (longest side 1200px, JPEG). */
async function shrink(file: File): Promise<File> {
 try {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 1_500_000) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob: Blob | null = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.88));
  return blob ? new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', {type: 'image/jpeg'}) : file;
 } catch {return file;}
}

export function PassportBulkUpload({pupils, classes, withPhoto, upload, refresh}: {
 pupils: MatchPupil[]; classes: string[]; withPhoto: string[];
 upload: (form: FormData) => Promise<{ok: boolean; message: string}>; refresh: () => Promise<void>;
}) {
 const [scope, setScope] = useState('');
 const [items, setItems] = useState<Item[]>([]);
 const [busy, setBusy] = useState(false);
 const pool = useMemo(() => scope ? pupils.filter(p => p.current_class === scope) : pupils, [pupils, scope]);
 const has = useMemo(() => new Set(withPhoto), [withPhoto]);
 const label = (p: MatchPupil) => `${pretty(p.name)} · ${p.current_class ?? 'No class'}`;

 const match = (name: string, list: MatchPupil[]) => {
  const m = matchPhoto(name, list);
  return m.pupil ? {pupilId: m.pupil.id, note: ''} : {pupilId: '', note: m.reason === 'ambiguous' ? `Could be ${m.candidates.map(label).join(' or ')}. Choose one.` : 'No matching pupil. Choose one or skip.'};
 };

 async function add(files: FileList | null) {
  if (!files) return;
  const found: File[] = [];
  for (const f of Array.from(files)) {
   if (/\.zip$/i.test(f.name)) {
    const entries = unzipSync(new Uint8Array(await f.arrayBuffer()));
    for (const [path, data] of Object.entries(entries)) if (isImage(path) && data.length) found.push(new File([new Uint8Array(data)], path.split('/').pop()!, {type: imageType(path)}));
   } else if (isImage(f.name)) found.push(f);
  }
  setItems(prev => [...prev, ...found.map((file, i) => ({key: `${Date.now()}-${i}-${file.name}`, name: file.name, file, preview: URL.createObjectURL(file), status: 'ready' as const, ...match(file.name, pool)}))]);
 }

 const rematch = (next: string) => {
  setScope(next);
  const list = next ? pupils.filter(p => p.current_class === next) : pupils;
  setItems(prev => prev.map(it => open(it) ? {...it, ...match(it.name, list)} : it));
 };
 const open = (i: Item) => i.status === 'ready' || i.status === 'failed';
 const chosen = items.filter(i => open(i) && i.pupilId);
 const dupes = new Set(chosen.map(i => i.pupilId).filter((id, i, all) => all.indexOf(id) !== i));

 async function start() {
  setBusy(true);
  for (const it of chosen) {
   if (dupes.has(it.pupilId)) continue;
   setItems(prev => prev.map(x => x.key === it.key ? {...x, status: 'uploading'} : x));
   const form = new FormData();
   form.set('pupil_id', it.pupilId); form.set('photo', await shrink(it.file));
   let result = {ok: false, message: 'Network problem, please retry'};
   try {result = await upload(form);} catch {}
   setItems(prev => prev.map(x => x.key === it.key ? {...x, status: result.ok ? 'done' : 'failed', message: result.message} : x));
  }
  await refresh().catch(() => {});
  setBusy(false);
 }

 const done = items.filter(i => i.status === 'done').length, failed = items.filter(i => i.status === 'failed').length;
 return <section className="sp-panel sp-passports">
  <div className="sp-passport-controls">
   <label>Class (helps matching)
    <select value={scope} onChange={e => rematch(e.target.value)} disabled={busy}>
     <option value="">Whole school</option>{classes.map(c => <option key={c}>{c}</option>)}
    </select>
   </label>
   <label>Photos or a .zip of photos
    <input type="file" accept="image/jpeg,image/png,image/webp,.zip,application/zip" multiple disabled={busy} onChange={e => {void add(e.target.files); e.target.value = '';}}/>
   </label>
  </div>
  <p className="sp-small">Name each photo after the child, e.g. <em>Kuti Adunni.jpg</em>. Matches appear below; check them, change any that are wrong, then upload. A new photo replaces the child’s old one.</p>
  {items.length > 0 && <>
   <ul className="sp-passport-list">{items.map(it => {
    const p = pupils.find(x => x.id === it.pupilId);
    return <li key={it.key} data-status={it.status}>
     {/* eslint-disable-next-line @next/next/no-img-element -- local preview of a file not yet uploaded */}
     <img src={it.preview} alt=""/>
     <div>
      <strong>{it.name}</strong>
      <select value={it.pupilId} disabled={!open(it) || busy} aria-label={`Pupil for ${it.name}`} onChange={e => setItems(prev => prev.map(x => x.key === it.key ? {...x, pupilId: e.target.value, note: ''} : x))}>
       <option value="">— Skip this photo —</option>
       {pool.map(x => <option key={x.id} value={x.id}>{label(x)}{has.has(x.id) ? ' (has a photo)' : ''}</option>)}
      </select>
      {it.note && open(it) && <small className="sp-passport-warn">{it.note}</small>}
      {it.pupilId && dupes.has(it.pupilId) && open(it) && <small className="sp-passport-warn">Two photos are matched to {p ? pretty(p.name) : 'this pupil'}. Change one.</small>}
      {it.status !== 'ready' && it.message !== undefined || it.status === 'uploading' ? <small className={it.status === 'failed' ? 'sp-passport-warn' : ''}>{it.status === 'uploading' ? 'Uploading…' : it.message}</small> : null}
     </div>
    </li>;
   })}</ul>
   <div className="sp-marks-save">
    <span aria-live="polite">{busy ? `Uploading ${done + failed + 1} of ${chosen.length}…` : done || failed ? `${done} uploaded${failed ? ` · ${failed} failed (press Upload to retry)` : ''}` : `${chosen.length} of ${items.length} photos matched`}</span>
    <button className="sp-button" type="button" disabled={busy || !chosen.length || dupes.size > 0} onClick={() => void start()}>{busy ? 'Uploading…' : `Upload ${chosen.length} ${chosen.length === 1 ? 'photo' : 'photos'}`}</button>
   </div>
  </>}
 </section>;
}
