export {createMemberNoticeInbox as createNativeNoticeInbox} from '@havana/shared';

import type {MemberNoticeInbox} from '@havana/shared';
type Grant={url:string;expiresAt:number};
type Entry={controller:AbortController;promise:Promise<Grant>;grant?:Grant;warmed:boolean};
const LIMIT=12,LOOKAHEAD=3,EXPIRY_MARGIN=15_000;
export function createNoticePhotoPool(request:(id:string,signal:AbortSignal)=>Promise<Grant>,
 prefetch:(url:string)=>Promise<boolean>,now=()=>Date.now()){
 const entries=new Map<string,Entry>();
 const peek=(id:string)=>{
  const grant=entries.get(id)?.grant;
  return grant&&grant.expiresAt>now()+EXPIRY_MARGIN?grant:null;
 };
 const invalidate=(id:string)=>{const old=entries.get(id);entries.delete(id);old?.controller.abort();};
 const clear=()=>{for(const id of entries.keys())invalidate(id);};
 const get=(id:string):Promise<Grant>=>{
  const cached=peek(id);
  if(cached)return Promise.resolve(cached);
  const existing=entries.get(id);
  if(existing&&!existing.grant)return existing.promise;
  if(existing)invalidate(id);
  // Bound speculative state without interrupting an in-flight visible photo.
  if(entries.size>=LIMIT){
   const victim=[...entries].find(([,entry])=>entry.grant)?.[0];
   if(victim)invalidate(victim);
  }
  const entry:Entry={controller:new AbortController(),promise:Promise.resolve({url:'',expiresAt:0}),warmed:false};
  entries.set(id,entry);
  entry.promise=Promise.resolve().then(()=>request(id,entry.controller.signal)).then(grant=>{
   if(entries.get(id)!==entry||entry.controller.signal.aborted)throw Error('Fotografía cancelada.');
   entry.grant=grant;return grant;
  }).catch(error=>{if(entries.get(id)===entry)entries.delete(id);throw error;});
  return entry.promise;
 };
 const warm=(inbox:MemberNoticeInbox|null)=>{
  const photos=(inbox?.sections?.admin.items??inbox?.items??[]).filter(item=>item.kind==='admin.announcement'&&item.attachment?.kind==='photo');
  const allowed=new Set(photos.map(item=>item.id));
  for(const id of entries.keys())if(!allowed.has(id))invalidate(id);
  for(const item of photos.slice(0,LOOKAHEAD)){
   const id=item.id,previous=entries.get(id);
   // A visible request already owns this URL. Do not start another download.
   if(previous&&!previous.grant)continue;
   if(previous&&peek(id))continue;
   const pending=get(id),entry=entries.get(id);
   if(!entry||entry.warmed)continue;
   entry.warmed=true;
   void pending.then(grant=>{
    if(entries.get(id)===entry&&!entry.controller.signal.aborted)return prefetch(grant.url);
   }).catch(()=>{});
  }
 };
 return {peek,get,invalidate,clear,warm};
}
