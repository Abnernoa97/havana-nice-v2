import {useRef,type ChangeEvent,type ReactNode,type TouchEvent} from 'react';
import type {MemberProfile} from '@havana/shared';
import PrivateProfileAvatar from './PrivateProfileAvatar';

type Props={name:string;photo:MemberProfile|undefined;required:boolean;token?:string|undefined;
 saving:boolean;error:string;onUpload:(photo:File)=>Promise<void>;onImageFailure:()=>void;onClose:()=>void;activityUnread?:number;onOpenActivity:()=>void;onBackActivity:()=>void;activityContent?:ReactNode;};
export default function MemberProfilePanel({name,photo,required,saving,error,onUpload,onImageFailure,onClose,token,activityUnread=0,onOpenActivity,onBackActivity,activityContent}:Props){
 const picker=useRef<HTMLInputElement|null>(null);
 const edge=useRef<{x:number;y:number}|null>(null);
 const startBack=(event:TouchEvent<HTMLDivElement>)=>{
  const t=event.changedTouches[0];
  edge.current=!required&&!saving&&event.touches.length===1&&t&&t.clientX<=32?{x:t.clientX,y:t.clientY}:null;
 };
 const endBack=(event:TouchEvent<HTMLDivElement>)=>{
  const s=edge.current,t=event.changedTouches[0];edge.current=null;
  if(!s||!t||required||saving)return;
  const dx=t.clientX-s.x,dy=Math.abs(t.clientY-s.y);
  if(dx>=80&&dx>dy*1.6){event.stopPropagation();if(activityContent)onBackActivity();else onClose();}
 };
 const select=(event:ChangeEvent<HTMLInputElement>)=>{
  const file=event.currentTarget.files?.[0];
  event.currentTarget.value='';
  if(file)void onUpload(file);
 };
 return <div className="hn-profile-overlay" role="dialog" aria-modal="true"
  aria-label={required?'Configurar foto de perfil':'Mi perfil'} onTouchStart={startBack} onTouchEnd={endBack} onTouchCancel={()=>{edge.current=null;}}>
  <section className={'hn-profile-card'+(activityContent?' hn-profile-activity':'')}>
   {activityContent&&!required?<><button type="button" className="hn-profile-back" onClick={onBackActivity}>‹ Mi perfil</button>{activityContent}</>:<>
   {!required&&<button type="button" className="hn-profile-close" onClick={onClose} aria-label="Cerrar perfil">×</button>}
   <div className="hn-profile-picture">
    <PrivateProfileAvatar photoUrl={photo?.photoUrl} photoVersion={photo?.photoVersion} name={name} token={token} actorId={photo?.actorId}
     onImageFailure={onImageFailure}/>
   </div>
   <h2>{required?'Tu foto de perfil':'Mi perfil'}</h2>
   <p>{required?('Hola, '+name+'. Agrega tu fotografía para comenzar.'):'Tu foto será visible para el equipo.'}</p>
   <p>Administración registra accesos y acciones dentro de esta aplicación para el seguimiento del equipo.</p>
   <input ref={picker} type="file" accept="image/*" className="hn-profile-file"
    onChange={select} aria-label="Elegir fotografía de perfil"/>
   <button type="button" disabled={saving} className="hn-profile-select"
    onClick={()=>picker.current?.click()}>{saving?'Guardando fotografía…':required?'Agregar mi foto':'Cambiar fotografía'}</button>
   {error&&<p className="hn-profile-error" role="alert">{error}</p>}
   {!required&&<button type="button" className="hn-profile-select" onClick={onOpenActivity}>Mi actividad{activityUnread?' · '+activityUnread:''}</button>}
   </>}
  </section>
 </div>;
}
