'use server';
import {randomUUID} from 'node:crypto';
import {redirect,notFound} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {requireSchoolAdmin} from './auth';
import {validMemberId} from './access-input';
import {preparePupilPhoto,pupilPhotoLimit} from './pupil-photo-image';
export async function uploadPupilPhoto(form:FormData){
 const {client}=await requireSchoolAdmin(),id=String(form.get('pupil_id')||'');if(!validMemberId(id))notFound();
 const url=`/school/pupils/${id}`,file=form.get('photo');
 const pupil=await client.from('teamville_pupils').select('id').eq('id',id).maybeSingle();if(pupil.error||!pupil.data)notFound();
 if(!(file instanceof File)||!file.size||file.size>pupilPhotoLimit)redirect(url+'?photo=invalid');
 let bytes:Buffer;try{bytes=await preparePupilPhoto(file.name,file.type,new Uint8Array(await file.arrayBuffer()));}catch{redirect(url+'?photo=invalid');}
 const old=await client.from('teamville_pupil_photos').select('path').eq('pupil_id',id).maybeSingle();if(old.error)redirect(url+'?photo=error');
 const path=`${id}/${randomUUID()}.jpg`,bucket=client.storage.from('teamville-pupil-photos');
 const upload=await bucket.upload(path,bytes,{contentType:'image/jpeg',upsert:false});if(upload.error)redirect(url+'?photo=error');
 const saved=await client.rpc('teamville_set_pupil_photo',{p_pupil:id,p_path:path});
 if(saved.error){await bucket.remove([path]);redirect(url+'?photo=error');}
 if(old.data?.path)await bucket.remove([old.data.path]);
 revalidatePath('/school','layout');redirect(url+'?photo=saved');
}

/** Bulk passport upload: one photo at a time, returning a result instead of redirecting. Administrators only. */
export async function uploadPassportPhoto(form:FormData):Promise<{ok:boolean;message:string}>{
 const {client}=await requireSchoolAdmin(),id=String(form.get('pupil_id')||''),file=form.get('photo');
 if(!validMemberId(id))return {ok:false,message:'Unknown pupil'};
 const pupil=await client.from('teamville_pupils').select('id').eq('id',id).maybeSingle();if(pupil.error||!pupil.data)return {ok:false,message:'Pupil not found'};
 if(!(file instanceof File)||!file.size||file.size>pupilPhotoLimit)return {ok:false,message:'Photo missing or larger than 3 MB'};
 let bytes:Buffer;try{bytes=await preparePupilPhoto(file.name,file.type,new Uint8Array(await file.arrayBuffer()));}catch{return {ok:false,message:'Not a usable JPG, PNG or WebP photo'};}
 const old=await client.from('teamville_pupil_photos').select('path').eq('pupil_id',id).maybeSingle();if(old.error)return {ok:false,message:'Could not check the current photo'};
 const path=`${id}/${randomUUID()}.jpg`,bucket=client.storage.from('teamville-pupil-photos');
 const upload=await bucket.upload(path,bytes,{contentType:'image/jpeg',upsert:false});if(upload.error)return {ok:false,message:'Upload failed, please retry'};
 const saved=await client.rpc('teamville_set_pupil_photo',{p_pupil:id,p_path:path});
 if(saved.error){await bucket.remove([path]);return {ok:false,message:'Could not save the photo, please retry'};}
 if(old.data?.path)await bucket.remove([old.data.path]);
 return {ok:true,message:'Uploaded'};
}
export async function refreshPassports(){await requireSchoolAdmin();revalidatePath('/school','layout');}
