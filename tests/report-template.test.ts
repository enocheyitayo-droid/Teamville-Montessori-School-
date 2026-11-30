import {describe,expect,it} from 'vitest';
import {reportTraits,suggestComment} from '../src/lib/teamville-school/report-template';
const report=(average:number)=>({pupil_name:'ADEBAYO, IREMIDE',average,subjects:[{subject:'MATHEMATICS',total:90},{subject:'FRENCH',total:40}]});
describe('report template',()=>{
 it('has the six affective and five psychomotor traits from the school template',()=>{expect(reportTraits).toHaveLength(11);});
 it('suggests a teacher comment using the pupil first name and subjects',()=>{
  const c=suggestComment(report(72),'teacher');
  expect(c).toContain('Iremide');expect(c).toContain('Mathematics');expect(c).toContain('French');
 });
 it('suggests a short head of school comment by band',()=>{
  expect(suggestComment(report(85),'head')).toMatch(/^An excellent result/);
  expect(suggestComment(report(45),'head')).toContain('work much harder');
 });
 it('stays within the 500-character comment limit',()=>{for(const a of [95,75,65,55,30])for(const w of ['teacher','head'] as const)expect(suggestComment(report(a),w).length).toBeLessThan(500);});
});
