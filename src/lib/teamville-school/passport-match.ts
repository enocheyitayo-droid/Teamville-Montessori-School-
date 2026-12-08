/** Match a photo's file name to a pupil, e.g. "Kuti Adunnioluwa.jpeg" → KUTI ADUNNI. */
export type MatchPupil = {id: string; name: string; current_class: string | null};
export type PhotoMatch = {pupil: MatchPupil | null; candidates: MatchPupil[]; reason: 'matched' | 'ambiguous' | 'none'};

export const nameWords = (text: string) =>
 text.replace(/\.[a-z0-9]+$/i, '').normalize('NFKD').replace(/[^A-Za-z]+/g, ' ').trim().toUpperCase().split(/\s+/).filter(w => w.length > 1);

function distance(a: string, b: string) {
 const row = Array.from({length: b.length + 1}, (_, i) => i);
 for (let i = 1; i <= a.length; i++) {
  let prev = row[0]; row[0] = i;
  for (let j = 1; j <= b.length; j++) {const tmp = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp;}
 }
 return row[b.length];
}
/** Same word, a longer form of it (ADUNNI / ADUNNIOLUWA), or a small spelling difference. */
export function sameWord(a: string, b: string) {
 if (a === b) return true;
 const [short, long] = a.length <= b.length ? [a, b] : [b, a];
 if (short.length >= 4 && long.startsWith(short)) return true;
 return short.length >= 6 && distance(a, b) <= 2;
}

/**
 * Best pupil for a file name. Needs at least two matching name words (or the single word of a one-word record).
 * Exact words count double, so "Kalu Aminat" prefers KALU AMINAT over KALU ... ALIMAT; ties stay unmatched.
 */
export function matchPhoto(fileName: string, pupils: MatchPupil[]): PhotoMatch {
 const words = nameWords(fileName);
 const scored = pupils.map(p => {
  const own = nameWords(p.name);
  const exact = own.filter(w => words.includes(w)).length;
  const near = own.filter(w => !words.includes(w) && words.some(f => sameWord(w, f))).length;
  const needed = Math.min(2, own.length);
  return {p, score: exact * 2 + near, cover: own.length ? (exact + near) / own.length : 0, ok: own.length > 0 && exact + near >= needed};
 }).filter(s => s.ok).sort((x, y) => y.score - x.score || y.cover - x.cover);
 if (!scored.length) return {pupil: null, candidates: [], reason: 'none'};
 const best = scored[0], top = scored.filter(s => s.score === best.score && s.cover === best.cover).map(s => s.p);
 return top.length === 1 ? {pupil: top[0], candidates: scored.slice(0, 3).map(s => s.p), reason: 'matched'} : {pupil: null, candidates: top, reason: 'ambiguous'};
}
