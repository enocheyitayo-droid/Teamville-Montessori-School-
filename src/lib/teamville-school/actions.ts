"use server";

import {redirect} from "next/navigation";
import {schoolClient,requireSchoolAccount} from "./auth";
import {validSchoolActivation} from "./model";
import {schoolService} from './service';
import {normaliseSchoolUsername} from './usernames';
import {pupilBaseUsername,pupilSecret} from './pupil-logins';
const loginError=()=>redirect("/school/login?error=signin");

export async function schoolSignIn(form:FormData){
  const identifier=String(form.get("email") || "").trim(),password=String(form.get("password") || "");
  // Pupils' first-name passwords can be short; Supabase still checks every real password.
  if(identifier.length>254 || password.length<2 || password.length>128)loginError();
  let email=identifier.toLowerCase(),pupil=false;
  if(!identifier.includes('@')){
    const username=normaliseSchoolUsername(identifier);if(!username)loginError();
    const service=schoolService(),lookup=(name:string,roles:string[])=>service.from('teamville_members').select('user_id,active,password_ready,role').eq('username',name).in('role',roles).maybeSingle();
    let match=await lookup(username!,['teacher','admin','student']);
    // Pupil shortcut chosen by the school: SURNAME as username, first name as password.
    if(!match.data){const derived=pupilBaseUsername(username!,password);if(derived&&derived!==username)match=await lookup(derived,['student']);}
    pupil=match.data?.role==='student';
    const credentials=match.data?.active?await service.from('teamville_username_credentials').select('auth_email,temporary_expires_at').eq('user_id',match.data.user_id).maybeSingle():null;
    if(credentials?.data&&!match.data?.password_ready&&(!credentials.data.temporary_expires_at||Date.parse(credentials.data.temporary_expires_at)<Date.now()))loginError();
    email=credentials?.data?.auth_email || 'unknown@teamville-login.invalid';
  }else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))loginError();
  const client=await schoolClient();
  let {data,error}=await client.auth.signInWithPassword({email,password});
  // A pupil who kept the first-name password: try its stored form.
  if((error||!data.user)&&pupil)({data,error}=await client.auth.signInWithPassword({email,password:pupilSecret(password)}));
  if(error || !data.user)return loginError();
  const {data:member}=await client.from("teamville_members").select("active,password_ready").eq("user_id",data.user.id).eq("active",true).maybeSingle();
  if(!member){await client.auth.signOut();return loginError();}
  redirect(member.password_ready?"/school":"/school/setup");
}
export async function schoolSignOut(){const client=await schoolClient();await client.auth.signOut();redirect("/school/login");}

export async function activateSchoolAccount(form:FormData){
  const hash=String(form.get("token_hash") || ""),type=String(form.get("type") || "");
  if(!validSchoolActivation(hash,type))redirect("/school/login?error=activation");
  const client=await schoolClient();
  const {error}=await client.auth.verifyOtp({token_hash:hash,type:type as "invite"|"recovery"});
  if(error)redirect("/school/login?error=activation");
  await requireSchoolAccount(true);
  redirect(type==='recovery'?"/school/setup?mode=reset":"/school/setup");
}
export async function setSchoolPassword(form:FormData){
  const {client,member}=await requireSchoolAccount(true);
  const password=String(form.get("password") || ""),confirmation=String(form.get("confirmation") || "");
  if(password.length<8 || password.length>128 || password!==confirmation)redirect("/school/setup?error=password");
  const {error}=await client.auth.updateUser({password});
  if(error)redirect("/school/setup?error=password");
  const result=await client.rpc("teamville_finish_setup");
  if(result.error)redirect("/school/setup?error=save");
  const out=await client.auth.signOut({scope:member.password_ready?"global":"others"});
  if(out.error)redirect("/school/setup?error=save");
  redirect(member.password_ready?"/school/login?reset=done":"/school");
}
