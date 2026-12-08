/**
 * Pupil logins, as chosen by the school: families type the SURNAME as the username and the
 * pupil's FIRST NAME as the password. Each pupil still has a unique account username
 * (SURNAME_FIRSTNAME), which the sign-in page derives from those two words.
 */
const clean = (word: string) => word.normalize('NFKD').replace(/[^A-Za-z]/g, '').toUpperCase();

/** [surname, first name] from a record stored surname first, e.g. "ADEBAYO, David Tunde". */
export function pupilNameParts(name: string): [string, string] {
 const [surname = '', first = ''] = name.split(/[\s,]+/).map(clean).filter(Boolean);
 return [surname, first];
}

/** Unique account username for a surname and first name, before any duplicate number. */
export function pupilBaseUsername(surname: string, first: string): string | null {
 const s = clean(surname), f = clean(first);
 if (!s) return null;
 let base = (f ? `${s}_${f}` : s).slice(0, 37).replace(/_$/, '');
 if (base.length < 3) base = base.padEnd(3, 'X');
 return base;
}

/** Account username for a pupil record; adds 2, 3… when the exact name is already taken. */
export function pupilUsername(name: string, taken: Set<string>): string | null {
 const base = pupilBaseUsername(...pupilNameParts(name));
 if (!base) return null;
 for (let n = 1; ; n++) {
  const candidate = n === 1 ? base : `${base}${n}`;
  if (!taken.has(candidate)) return candidate;
 }
}

/** The stored password behind a first-name password (Supabase needs at least 6 characters). */
export function pupilSecret(firstName: string) {
 return `${clean(firstName)}-teamville-pupil`;
}

/** Private sign-in address behind a pupil account. It is never shown to families and receives no email. */
export function pupilLoginEmail(username: string) {
 return `${username.toLowerCase()}@pupils.teamvillemontessorischool.com`;
}
