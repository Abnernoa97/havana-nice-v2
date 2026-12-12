import {HAVANA_V2_DEV_API_BASE_URL as API} from './api-base';

export type MemberNoticeKind=
 'story.created'|'story.reaction'|'story.comment'|'story.voice'|
 'chat.reaction'|'chat.message'|'calendar.event'|'family.media'|'repertoire.updated'|'profile.photo'|'book.updated'|'admin.announcement';
export type MemberNoticeAttachment={kind:'photo'|'video';mimeType:string;sizeBytes:number};
export interface MemberNotice {
 id:string;actorId:string;name:string;kind:MemberNoticeKind;
 targetId:string;emoji:string;preview:string;createdAt:number;readAt:number|null;attachment?:MemberNoticeAttachment;
}
export type MemberNoticeScope='admin'|'activity';
export interface MemberNoticeSection {items:MemberNotice[];unread:number}
export interface MemberNoticeInbox extends MemberNoticeSection {sections?:Record<MemberNoticeScope,MemberNoticeSection>}
export function memberNoticeSection(inbox:MemberNoticeInbox,scope:MemberNoticeScope):MemberNoticeSection{
 const section=inbox.sections?.[scope];
 const items=(section?.items??inbox.items).filter(item=>(item.kind==='admin.announcement')===(scope==='admin'));
 return {items,unread:section?.unread??items.filter(item=>item.readAt===null).length};
}
export class MemberNoticeApiError extends Error {
 constructor(message:string,readonly status:number){super(message);this.name='MemberNoticeApiError';}
}
export async function getMemberNotices(token:string,base=API,signal?:AbortSignal):Promise<MemberNoticeInbox>{
 const result=await fetch(base+'/api/notices',{
  cache:'no-store',headers:{Authorization:'Bearer '+token},
  ...(signal?{signal}:{})
 });
 const body=await result.json().catch(()=>({error:'Notificaciones no disponibles.'})) as
  Partial<MemberNoticeInbox>&{error?:string};
 if(!result.ok)throw new MemberNoticeApiError(body.error||'No se pudieron leer las notificaciones.',result.status);
 return {items:body.items||[],unread:body.unread||0,...(body.sections?{sections:body.sections}:{})};
}
export async function markMemberNoticesRead(token:string,id?:string,base=API,scope?:MemberNoticeScope):Promise<void>{
 const result=await fetch(base+'/api/notices/read'+(!id&&scope?'/'+scope:''),{
  method:'POST',cache:'no-store',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({id:id||null})
 });
 const body=await result.json().catch(()=>({error:'No se pudo marcar como leído.'})) as {error?:string};
 if(!result.ok)throw new MemberNoticeApiError(body.error||'No se pudo marcar como leído.',result.status);
}
export function memberNoticeMessage(item:Pick<MemberNotice,'name'|'kind'|'emoji'>&Partial<Pick<MemberNotice,'preview'>>):string{
 switch(item.kind){
  case 'story.created':return item.name+(item.preview?.match(/^(\d+) nuevos Estados publicados$/)?' publicó '+item.preview.split(' ')[0]+' Estados':' publicó un nuevo Estado');
  case 'story.reaction':return item.name+' reaccionó '+(item.emoji||'❤️')+' a tu estado';
  case 'story.comment':return item.name+' comentó tu estado';
  case 'story.voice':return item.name+' te envió una nota de voz en tu estado';
  case 'chat.reaction':return item.name+' reaccionó '+(item.emoji||'❤️')+' a tu mensaje';
  case 'chat.message':return item.name+(item.preview==='Nueva foto en Chat'?' envió una foto al Chat':item.preview==='Nuevo video en Chat'?' envió un video al Chat':' envió un mensaje al equipo');
  case 'calendar.event':return 'HAVANANICE-CALENDARIO📆';
  case 'family.media':return 'Administración agregó '+(item.preview==='Nuevo video en Familia'?'un video':'una foto')+' al álbum de '+item.name;
  case 'profile.photo':return item.name+' actualizó su foto de perfil';
  case 'repertoire.updated':return item.preview?.includes('repertorio general')?'Administración actualizó el repertorio general':'Administración actualizó tu repertorio del evento';
  case 'book.updated':return 'Administración actualizó el BOOK 3D';
  case 'admin.announcement':return 'Mensaje de Administración';
  default:return 'Nueva actividad del equipo';
 }
}

// Keep notification clicks aligned with their real module, not the Admin inbox.
export function memberNoticeDestination(kind:unknown):'notices'|'chat'|'home'|'family'|'calendar'|'repertoire'{
 if(kind==='admin.announcement'||kind==='notices')return 'notices';
 if(typeof kind!=='string')return 'home';
 if(kind.startsWith('chat.'))return 'chat';
 if(kind.startsWith('family.')||kind==='book.updated')return 'family';
 if(kind.startsWith('calendar.'))return 'calendar';
 if(kind.startsWith('repertoire.'))return 'repertoire';
 return 'home';
}

// Only server-confirmed read rows may clear the matching system alert.
export function confirmedReadNoticeIds(inbox:MemberNoticeInbox):Set<string>{
 const result=new Set<string>();
 for(const item of [...inbox.items,...(inbox.sections?.admin.items??[]),...(inbox.sections?.activity.items??[])]){
  if(item.readAt!==null&&Number.isFinite(item.readAt)&&/^[a-f0-9-]{36}$/i.test(item.id))result.add(item.id);
 }
 return result;
}

/** Android's system-rendered FCM notices can omit custom data; their unique
 *  tag survives in the Expo foreign-notification identifier instead. */
export function presentedAndroidNoticeId(identifier:string,data:unknown):string|null{
 const raw=data&&typeof data==='object'?(data as {noticeId?:unknown}).noticeId:undefined;
 if(typeof raw==='string'&&/^[a-f0-9-]{36}$/i.test(raw))return raw;
 const match=identifier.match(/^expo-notifications:\/\/foreign_notifications\?([^#]*)$/);
 if(!match)return null;
 const tag=match[1]?.split('&').find(part=>part.startsWith('tag='))?.slice(4);
 return tag&&/^[a-f0-9-]{36}$/i.test(tag)?tag:null;
}

export async function getNoticeAttachment(token:string,id:string,signal?:AbortSignal):Promise<{url:string;expiresAt:number}>{
 if(!/^[a-f0-9-]{36}$/i.test(id))throw Error('Adjunto inválido.');
 const response=await fetch(API+'/api/notices/media/'+id,{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+token},...(signal?{signal}:{})});
 const body=await response.json() as {url?:string;expiresAt?:number;error?:string};
 if(!response.ok||typeof body.url!=='string'||!/^\/api\/notices\/media\/file\/[a-f0-9]{32}$/.test(body.url)||typeof body.expiresAt!=='number')throw new MemberNoticeApiError(body.error||'No se pudo abrir el adjunto.',response.status);
 return {url:API+body.url,expiresAt:body.expiresAt};
}
