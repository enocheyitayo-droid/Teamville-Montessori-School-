import {requireSchoolAccount} from '@/lib/teamville-school/auth';
import {suggestPupils,type PupilSuggestion} from '@/lib/teamville-school/pupil-search';
export async function GET(request:Request){
 const {client}=await requireSchoolAccount(),query=new URL(request.url).searchParams.get('q')?.trim()||'';
 const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};
 if(!query||query.length>120)return Response.json({pupils:[]},{headers});
 // Search in the database and return a small candidate set rather than downloading
 // every pupil record on each keystroke. RLS still limits results to this account.
 const escapeLike=(value:string)=>value.replace(/[\\%_,()]/g,' ');
 const terms=query.split(/\s+/).map(escapeLike).filter(Boolean).slice(0,8);
 let names=client.from('teamville_pupils').select('id,name,current_class,enrolment_status,admission_number').order('name').limit(40);
 for(const term of terms)names=names.ilike('name',`%${term}%`);
 const admission=client.from('teamville_pupils').select('id,name,current_class,enrolment_status,admission_number').ilike('admission_number',`%${escapeLike(query)}%`).limit(20);
 const [nameResult,admissionResult]=await Promise.all([names,admission]);
 if(nameResult.error||admissionResult.error)return Response.json({error:'Search is temporarily unavailable.'},{status:503,headers});
 const candidates=new Map<string,PupilSuggestion>();
 for(const pupil of [...nameResult.data,...admissionResult.data])candidates.set(pupil.id,pupil as PupilSuggestion);
 return Response.json({pupils:suggestPupils([...candidates.values()],query)},{headers});
}
