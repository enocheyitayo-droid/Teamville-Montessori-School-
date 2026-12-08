import {describe,expect,it} from 'vitest';
import {matchPhoto,sameWord} from '../src/lib/teamville-school/passport-match';
const pupils=[
 {id:'1',name:'KUTI ADUNNI',current_class:'Grade 5'},
 {id:'2',name:'PETER AMOS',current_class:'Grade 4'},
 {id:'3',name:'ABA OLUWADUNSIMIRE FEMI',current_class:'Grade 4'},
 {id:'4',name:'ODUA TEMIFOLUWA',current_class:'Grade 5'},
 {id:'5',name:'OKON DAVID',current_class:'Grade 1'},
 {id:'6',name:'OKON DAVID',current_class:'Grade 3'},
 {id:'7',name:'Samuel',current_class:'Grade 1'},
 {id:'8',name:'KALU AMINAT',current_class:'Grade 5'},
 {id:'9',name:'KALU BOLA ALIMAT',current_class:'Grade 1'},
 {id:'10',name:'ODUA VICTORIA DAMI',current_class:'Nursery 1'},
];
describe('matchPhoto',()=>{
 it('matches a longer first name',()=>{expect(matchPhoto('Kuti Adunnioluwa.jpeg',pupils).pupil?.id).toBe('1');});
 it('matches names in a different order',()=>{expect(matchPhoto('Amos Peter.jpeg',pupils).pupil?.id).toBe('2');});
 it('tolerates a small spelling difference and an extra name',()=>{expect(matchPhoto('Aba Femi Oluwadusimire.jpeg',pupils).pupil?.id).toBe('3');expect(matchPhoto('Odua Temifoluwa Victor.JPG',pupils).pupil?.id).toBe('4');});
 it('refuses to guess between two pupils with the same name',()=>{const m=matchPhoto('Okon David.png',pupils);expect(m.pupil).toBeNull();expect(m.reason).toBe('ambiguous');expect(m.candidates).toHaveLength(2);});
 it('needs two matching words, so a shared surname alone is not enough',()=>{expect(matchPhoto('Kuti Tunde.jpg',pupils).reason).toBe('none');});
 it('prefers exact words over near spellings',()=>{expect(matchPhoto('Kalu Aminat.jpeg',pupils).pupil?.id).toBe('8');});
 it('prefers the pupil whose name is fully covered',()=>{expect(matchPhoto('Odua Temifoluwa Victor.jpeg',pupils).pupil?.id).toBe('4');});
 it('matches a one-word record by that word',()=>{expect(matchPhoto('samuel.jpeg',pupils).pupil?.id).toBe('7');});
 it('does not treat short different words as the same',()=>{expect(sameWord('ADE','ADA')).toBe(false);expect(sameWord('OLUWADUNSIMIRE','OLUWADUSIMIRE')).toBe(true);});
});
