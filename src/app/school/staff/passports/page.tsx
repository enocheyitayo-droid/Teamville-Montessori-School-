import type {Metadata} from 'next';
import Link from 'next/link';
import {requireSchoolAdmin} from '@/lib/teamville-school/auth';
import {schoolClassOptions} from '@/lib/teamville-school/model';
import {uploadPassportPhoto,refreshPassports} from '@/lib/teamville-school/photo-actions';
import {PassportBulkUpload} from '../../_components/passport-bulk';

export const metadata: Metadata = {title: 'Bulk passport upload'};

export default async function BulkPassports(){
 const {client}=await requireSchoolAdmin();
 const [pupils,photos]=await Promise.all([
  client.from('teamville_pupils').select('id,name,current_class').eq('enrolment_status','active').order('name'),
  client.from('teamville_pupil_photos').select('pupil_id'),
 ]);
 if(pupils.error||photos.error)throw new Error('Unable to load pupils.');
 const all=pupils.data as {id:string;name:string;current_class:string|null}[];
 const withPhoto=(photos.data||[]).map(p=>p.pupil_id as string);
 const classes=schoolClassOptions.filter(c=>all.some(p=>p.current_class===c));
 const missing=classes.map(c=>({c,n:all.filter(p=>p.current_class===c&&!withPhoto.includes(p.id)).length})).filter(x=>x.n);
 return <main id="main-content" className="sp-main">
  <Link href="/school/staff" className="sp-back">← Accounts & access</Link>
  <div className="sp-top"><div>
   <span className="sp-eyebrow">Administrator only</span>
   <h1>Bulk passport upload</h1>
   <p>Add many passport photos at once. Each photo is matched to a pupil by its file name and appears on their report card.</p>
  </div></div>
  <p className="sp-small">{withPhoto.length} of {all.length} pupils have a photo.{missing.length?` Still missing: ${missing.map(x=>`${x.c} (${x.n})`).join(', ')}.`:''}</p>
  <PassportBulkUpload pupils={all} classes={classes} withPhoto={withPhoto} upload={uploadPassportPhoto} refresh={refreshPassports}/>
 </main>;
}
