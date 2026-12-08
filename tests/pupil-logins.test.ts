import {describe,expect,it} from 'vitest';
import {pupilBaseUsername,pupilLoginEmail,pupilNameParts,pupilSecret,pupilUsername} from '../src/lib/teamville-school/pupil-logins';

describe('pupilUsername',()=>{
 it('joins surname and first name in capitals',()=>{expect(pupilUsername('Okon Ifeoma',new Set())).toBe('OKON_IFEOMA');});
 it('ignores middle names, commas and extra spaces',()=>{expect(pupilUsername(' ETIM,  Oluwakemisola Bunmi ',new Set())).toBe('ETIM_OLUWAKEMISOLA');});
 it('drops characters a username cannot hold',()=>{expect(pupilUsername("O'Neil-Adeyemi Zoë",new Set())).toBe('ONEILADEYEMI_ZOE');});
 it('adds a number when the name is already taken',()=>{expect(pupilUsername('Okon David',new Set(['OKON_DAVID','OKON_DAVID2']))).toBe('OKON_DAVID3');});
 it('stays within 40 characters and the database pattern',()=>{const u=pupilUsername('Oluwadamilareoluwaseun Oluwatobilobaayomide',new Set())!;expect(u.length).toBeLessThanOrEqual(40);expect(u).toMatch(/^[A-Z][A-Z0-9_]{2,39}$/);});
 it('returns null when there is no usable name',()=>{expect(pupilUsername('  -- ',new Set())).toBeNull();});
});
describe('surname + first-name sign-in',()=>{
 it('derives the same account from what families type, in any letter case',()=>{
  const [s,f]=pupilNameParts('OKON, David Tunde');
  expect(pupilBaseUsername('okon','david')).toBe(pupilBaseUsername(s,f));
  expect(pupilBaseUsername('Okon','DAVID')).toBe('OKON_DAVID');
 });
 it('stores a first-name password Supabase will accept, case-insensitively',()=>{
  expect(pupilSecret('Tomi')).toBe(pupilSecret('TOMI'));
  expect(pupilSecret('Ife').length).toBeGreaterThanOrEqual(6);
 });
 it('uses a private sign-in address',()=>{expect(pupilLoginEmail('OKON_DAVID')).toBe('okon_david@pupils.teamvillemontessorischool.com');});
});
