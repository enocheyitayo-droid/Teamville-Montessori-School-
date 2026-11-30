import {describe,expect,it} from 'vitest';
import {pupilBaseUsername,pupilLoginEmail,pupilNameParts,pupilSecret,pupilUsername} from '../src/lib/teamville-school/pupil-logins';

describe('pupilUsername',()=>{
 it('joins surname and first name in capitals',()=>{expect(pupilUsername('Adebayo Iremide',new Set())).toBe('ADEBAYO_IREMIDE');});
 it('ignores middle names, commas and extra spaces',()=>{expect(pupilUsername(' YOLOYE,  Morireoluwa Olufunso ',new Set())).toBe('YOLOYE_MORIREOLUWA');});
 it('drops characters a username cannot hold',()=>{expect(pupilUsername("O'Neil-Adeyemi Zoë",new Set())).toBe('ONEILADEYEMI_ZOE');});
 it('adds a number when the name is already taken',()=>{expect(pupilUsername('Adebayo David',new Set(['ADEBAYO_DAVID','ADEBAYO_DAVID2']))).toBe('ADEBAYO_DAVID3');});
 it('stays within 40 characters and the database pattern',()=>{const u=pupilUsername('Oluwadamilareoluwaseun Oluwatobilobaayomide',new Set())!;expect(u.length).toBeLessThanOrEqual(40);expect(u).toMatch(/^[A-Z][A-Z0-9_]{2,39}$/);});
 it('returns null when there is no usable name',()=>{expect(pupilUsername('  -- ',new Set())).toBeNull();});
});
describe('surname + first-name sign-in',()=>{
 it('derives the same account from what families type, in any letter case',()=>{
  const [s,f]=pupilNameParts('ADEBAYO, David Tunde');
  expect(pupilBaseUsername('adebayo','david')).toBe(pupilBaseUsername(s,f));
  expect(pupilBaseUsername('Adebayo','DAVID')).toBe('ADEBAYO_DAVID');
 });
 it('stores a first-name password Supabase will accept, case-insensitively',()=>{
  expect(pupilSecret('Tomi')).toBe(pupilSecret('TOMI'));
  expect(pupilSecret('Ife').length).toBeGreaterThanOrEqual(6);
 });
 it('uses a private sign-in address',()=>{expect(pupilLoginEmail('ADEBAYO_DAVID')).toBe('adebayo_david@pupils.teamvillemontessorischool.com');});
});
