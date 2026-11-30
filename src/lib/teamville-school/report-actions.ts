'use server';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {requireSchoolAccount,requireSchoolAdmin} from './auth';
import {validMemberId} from './access-input';
import {currentSchoolSession} from './model';
import {reportTraits} from './report-template';

const text=(f:FormData,k:string)=>String(f.get(k)||'').trim();
const mark=/^(10(\.0{1,2})?|\d(\.\d{1,2})?)$/;
async function staff(){const a=await requireSchoolAccount();if(!['admin','teacher'].includes(a.member.role))redirect('/school');return a;}
const back=(cycle:string,extra:string)=>`/school/results?cycle=${encodeURIComponent(cycle)}&${extra}`;

/** CA1, CA2, CA3 (each out of 10) for one subject, for the class. */
export async function saveClassCaParts(form:FormData){
 const {client}=await staff(),cycle=text(form,'cycle'),subject=text(form,'subject');
 const to=back(cycle,`subject=${encodeURIComponent(subject)}`);
 const ids=[...new Set([...form.keys()].filter(k=>/^ca[123]_/.test(k)).map(k=>k.slice(4)))];
 const rows=ids.map(id=>({id,subject,ca1:text(form,`ca1_${id}`),ca2:text(form,`ca2_${id}`),ca3:text(form,`ca3_${id}`)}));
 if(!validMemberId(cycle)||!subject||!rows.length||rows.length>200||rows.some(r=>!validMemberId(r.id)||[r.ca1,r.ca2,r.ca3].some(v=>v!==''&&!mark.test(v))))redirect(`${to}&error=check#enter-marks`);
 const r=await client.rpc('teamville_save_ca_parts',{p_cycle:cycle,p_rows:rows});
 revalidatePath('/school/results');
 redirect(`${to}&${r.error?'error=check':'entrySaved=1'}#enter-marks`);
}

/** One trait (5 best to 1) for every pupil in the class. */
export async function saveClassRatings(form:FormData){
 const {client}=await staff(),cycle=text(form,'cycle'),trait=text(form,'trait');
 const to=back(cycle,`trait=${encodeURIComponent(trait)}`);
 const rows=[...form.keys()].filter(k=>k.startsWith('rate_')).map(k=>({id:k.slice(5),value:text(form,k)}));
 if(!validMemberId(cycle)||!(reportTraits as readonly string[]).includes(trait)||!rows.length||rows.length>200||rows.some(r=>!validMemberId(r.id)||!['','1','2','3','4','5'].includes(r.value)))redirect(`${to}&error=check#ratings`);
 const r=await client.rpc('teamville_save_class_ratings',{p_cycle:cycle,p_trait:trait,p_rows:rows});
 revalidatePath('/school/results');
 redirect(`${to}&${r.error?'error=check':'ratingsSaved=1'}#ratings`);
}

/** Head of school's comment for one pupil (administrators only). */
export async function saveHeadComment(form:FormData){
 const {client}=await requireSchoolAdmin(),cycle=text(form,'cycle'),pupil=text(form,'pupil'),comment=text(form,'head_comment');
 const to=back(cycle,`pupil=${encodeURIComponent(pupil)}`);
 if(!validMemberId(cycle)||!validMemberId(pupil)||comment.length>500)redirect(`${to}&error=check#head-comment`);
 const r=await client.rpc('teamville_save_head_comment',{p_cycle:cycle,p_pupil:pupil,p_comment:comment});
 revalidatePath('/school/results');
 redirect(`${to}&${r.error?'error=check':'headSaved=1'}#head-comment`);
}

/** Fill every empty head-of-school comment in the class with the suggested comment (administrators only). */
export async function fillHeadComments(form:FormData){
 const {client}=await requireSchoolAdmin(),cycle=text(form,'cycle');
 const rows=JSON.parse(text(form,'suggestions')||'[]') as {pupil:string;comment:string}[];
 if(!validMemberId(cycle)||!Array.isArray(rows)||rows.length>200||rows.some(r=>!validMemberId(r.pupil)||typeof r.comment!=='string'||r.comment.length>500))redirect(back(cycle,'error=check#head-comment'));
 let failed=0;
 for(const row of rows){const r=await client.rpc('teamville_save_head_comment',{p_cycle:cycle,p_pupil:row.pupil,p_comment:row.comment});if(r.error)failed++;}
 revalidatePath('/school/results');
 redirect(back(cycle,`${failed?'error=check':`headFilled=${rows.length}`}#head-comment`));
}

/** Head of school's name and term dates shown on every report (administrators only). */
export async function saveReportSettings(form:FormData){
 const {client}=await requireSchoolAdmin(),term=Number(form.get('term')),date=(k:string)=>{const v=text(form,k);return /^\d{4}-\d{2}-\d{2}$/.test(v)?v:null;};
 if(![1,2,3].includes(term)||text(form,'head_name').length>120)redirect('/school/results/print?error=settings');
 const r=await client.rpc('teamville_save_report_settings',{p_session:currentSchoolSession,p_term:term,p_head_name:text(form,'head_name'),p_term_end:date('term_end'),p_next_term:date('next_term')});
 revalidatePath('/school','layout');
 redirect(`/school/results/print?${r.error?'error=settings':'settingsSaved=1'}`);
}
