'use server';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {requireSchoolAdmin} from './auth';
import {schoolService} from './service';
import {validMemberId} from './access-input';
import {readablePupilName,schoolClassOptions} from './model';
import {pupilLoginEmail,pupilNameParts,pupilSecret,pupilUsername} from './pupil-logins';

const page='/school/staff/pupil-logins';

/** Creates a login (username: SURNAME, password: first name) for one pupil, a class, or the whole school (class "__all__"). */
export async function createPupilLogins(form:FormData){
 const {client,member}=await requireSchoolAdmin();
 const className=String(form.get('class')||''),only=String(form.get('pupil')||'');
 const everyone=className==='__all__';
 if((!everyone&&!schoolClassOptions.includes(className))||(only&&!validMemberId(only)))redirect(`${page}?error=check`);
 const back=everyone?`${page}?all=1`:`${page}?class=${encodeURIComponent(className)}`;
 let query=client.from('teamville_pupils').select('id,name').eq('enrolment_status','active').order('name');
 if(!everyone)query=query.eq('current_class',className);
 if(only)query=query.eq('id',only);
 const service=schoolService();
 const [pupils,links,names]=await Promise.all([query,client.from('teamville_student_access').select('pupil_id'),service.from('teamville_members').select('username').not('username','is',null)]);
 if(pupils.error||links.error||names.error)redirect(`${back}&error=provider`);
 const linked=new Set((links.data||[]).map(row=>row.pupil_id as string));
 const taken=new Set((names.data||[]).map(row=>row.username as string));
 let created=0,failed=0;
 for(const pupil of (pupils.data||[]) as {id:string;name:string}[]){
  if(linked.has(pupil.id))continue;
  const username=pupilUsername(pupil.name,taken);
  if(!username){failed++;continue;}
  taken.add(username);
  const email=pupilLoginEmail(username);
  const user=await service.auth.admin.createUser({email,password:pupilSecret(pupilNameParts(pupil.name)[1]||pupilNameParts(pupil.name)[0]),email_confirm:true});
  if(user.error||!user.data.user){failed++;continue;}
  const id=user.data.user.id;
  const added=await service.from('teamville_members').insert({user_id:id,name:readablePupilName(pupil.name),role:'student',active:true,password_ready:true,username});
  const credential=added.error?added:await service.from('teamville_username_credentials').insert({user_id:id,auth_email:email,temporary_expires_at:null});
  // The school's own access function links the login to the pupil, as for invited accounts.
  const access=credential.error?credential:await client.rpc('teamville_admin_set_access',{p_user_id:id,p_classes:[],p_pupil_ids:[pupil.id],p_verified:true});
  if(access.error){
   await service.from('teamville_username_credentials').delete().eq('user_id',id);
   await service.from('teamville_members').delete().eq('user_id',id);
   await service.auth.admin.deleteUser(id);
   failed++;continue;
  }
  created++;
 }
 await client.from('teamville_operation_audit').insert({actor:member.user_id,action:'pupil_logins_created',detail:{class:className,created,failed}});
 revalidatePath(page);
 redirect(`${back}&created=${created}&failed=${failed}`);
}
