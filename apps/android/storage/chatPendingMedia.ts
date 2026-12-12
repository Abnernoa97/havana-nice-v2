// Private, isolated V2 attachment queue. Never touch the session/outbox key,
// Google Drive, R2, or existing chatPhotoCache. The app owns its pending files.
import Storage from 'expo-sqlite/kv-store';
import {File,Paths} from 'expo-file-system';
import {
 CHAT_MEDIA_MAX_PER_SEND,validateChatMediaSelection,type ChatMediaSelection,
} from '@havana/shared';

export type PendingNativeChatMedia=ChatMediaSelection&{id:string;posterUri?:string;
 // Only NEW selections carry this marker. Older/retried R2 objects must keep their exact bytes.
 videoInput?:{width:number;height:number;durationMs?:number}};
type Stored={actorId:string;updatedAt:number;items:readonly PendingNativeChatMedia[]};
const KEY='hn-v2-chat-media-draft-v1';
const COPY_BUDGET=80*1024*1024; // photos only
const VIDEO_FREE_SPACE_RESERVE=64*1024*1024;
const PREFIX='hn-v2-chat-pending-';
const ORPHAN_TTL=48*60*60*1000;
let lastSweep=0;
// Cleanup is narrowly limited to old staging files owned by this feature.
function pruneExpiredNativeChatStaging(protectedUris:ReadonlySet<string>){
 const now=Date.now();
 if(now-lastSweep<24*60*60*1000)return;
 lastSweep=now;
 try{
   for(const entry of Paths.document.list()){
     if(!(entry instanceof File)||!entry.name.startsWith(PREFIX)||protectedUris.has(entry.uri))continue;
     const age=entry.modificationTime===null?0:now-entry.modificationTime;
     if(age>ORPHAN_TTL)entry.delete();
   }
 }catch{/* Storage may be unavailable; never touch other directories. */}
}

export function isNativePendingStaged(item:PendingNativeChatMedia):boolean{
 const root=Paths.document.uri.replace(/\/$/,'')+'/';
 return item.uri.startsWith(root+PREFIX);
}
function removeStagedFile(item:PendingNativeChatMedia){
 if(isNativePendingStaged(item))try{const file=new File(item.uri);if(file.exists)file.delete();}catch{}
 const root=Paths.document.uri.replace(/\/$/,'')+'/';
 if(item.posterUri===root+PREFIX+item.id+'-poster.jpg')
  try{const poster=new File(item.posterUri);if(poster.exists)poster.delete();}catch{}
}
export function discardNativePendingMedia(item:PendingNativeChatMedia):void{
 removeStagedFile(item);
}
export async function storeNativePendingMedia(actorId:string,items:readonly PendingNativeChatMedia[]):Promise<void>{
 if(!actorId)return;
 if(!items.length){await Storage.removeItem(KEY);return;}
 await Storage.setItem(KEY,JSON.stringify({actorId,updatedAt:Date.now(),items} satisfies Stored));
}
export async function loadNativePendingMedia(actorId:string,onUnavailable?:(count:number)=>void):Promise<PendingNativeChatMedia[]>{
 if(!actorId)return [];
 const raw=await Storage.getItem(KEY);
 if(!raw){pruneExpiredNativeChatStaging(new Set());return [];}
 let data:Stored;
 try{data=JSON.parse(raw) as Stored;}catch{
  // A corrupt manifest is not proof that originals are abandoned.
  throw Error('No se pudo leer la selección guardada.');
 }
 if(!data||!Array.isArray(data.items)||data.items.length>CHAT_MEDIA_MAX_PER_SEND||!Number.isFinite(data.updatedAt))
  throw Error('No se pudo verificar la selección guardada.');
 // Installation belongs to one authorized member. Do not expose old selections
 // or sweep their files merely because the current owner changed.
 if(data.actorId!==actorId)return [];
 const protectedUris=new Set<string>();
 for(const item of data.items){
  if(typeof item?.uri==='string')protectedUris.add(item.uri);
  if(typeof item?.posterUri==='string')protectedUris.add(item.posterUri);
 }
 pruneExpiredNativeChatStaging(protectedUris);
 const valid=data.items.filter(item=>{
  if(!item||validateChatMediaSelection(item)!==null)return false;
  try{const file=new File(item.uri);return file.exists&&file.size===item.sizeBytes;}catch{return false;}
 });
 // Don't rewrite the manifest when storage is temporarily unreadable.
 // Explicit cancellation or server confirmation is the only normal removal.
 if(valid.length!==data.items.length)onUnavailable?.(data.items.length-valid.length);
 return valid;
}
// Large video originals are not subject to the small photo draft budget.
// Native asynchronous disk copy; never decode or load the video into JS memory.
export async function stageNativePendingVideo(item:PendingNativeChatMedia,current:()=>boolean):Promise<PendingNativeChatMedia>{
 if(item.kind!=='video'||!current())throw Error('Selección cancelada.');
 const source=new File(item.uri);
 if(!source.exists||source.size!==item.sizeBytes||source.size<=0)
  throw Error('No se puede leer el video original. Elígelo de nuevo desde la galería.');
 if(isNativePendingStaged(item))return item;
 const pickerRoot=Paths.cache.uri.replace(/\/$/,'')+'/ImagePicker/';
 // Move only Expo's own private picker copy; never move the gallery original.
 const ownedPickerCopy=item.uri.startsWith(pickerRoot)&&!item.uri.slice(pickerRoot.length).includes('/')&&
  !item.uri.slice(pickerRoot.length).includes('..');
 if(Paths.availableDiskSpace<(ownedPickerCopy?0:item.sizeBytes)+VIDEO_FREE_SPACE_RESERVE)
  throw Error('No hay espacio libre suficiente para proteger este video.');
 const id=item.id.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,70);
 const extension=item.mimeType==='video/quicktime'?'.mov':'.mp4';
 const destination=new File(Paths.document,PREFIX+id+extension);
 try{
  if(ownedPickerCopy)await source.move(destination);
  else await source.copy(destination);
  if(!current())throw Error('Selección cancelada.');
  if(!destination.exists||destination.size!==item.sizeBytes)throw Error('La copia del video quedó incompleta.');
  return {...item,uri:destination.uri};
 }catch(error){
  try{if(destination.exists)destination.delete();}catch{}
  throw error;
 }
}
export async function preserveNativePendingMedia(
 items:readonly PendingNativeChatMedia[],existingBytes=0
):Promise<{items:PendingNativeChatMedia[];uncopied:boolean}>{
 const result:PendingNativeChatMedia[]=[];
 let copiedBytes=existingBytes+items.filter(item=>item.kind==='photo'&&isNativePendingStaged(item)).reduce((sum,item)=>sum+item.sizeBytes,0);
 let uncopied=false;
 for(const item of items){
   if(isNativePendingStaged(item)){result.push(item);continue;}
   // Video is staged before admission by the single selection lane.
   if(item.kind==='video'){result.push(item);uncopied=true;continue;}
   if(copiedBytes+item.sizeBytes>COPY_BUDGET||Paths.availableDiskSpace<item.sizeBytes+VIDEO_FREE_SPACE_RESERVE){
     result.push(item);uncopied=true;continue;
   }
   const extension=item.mimeType==='image/heic'?'.heic':
     item.mimeType==='image/heif'?'.heif':
     item.mimeType==='image/png'?'.png':
     item.mimeType==='image/webp'?'.webp':'.jpg';
   const id=item.id.replace(/[^a-zA-Z0-9_-]/g,'').slice(0,70);
   const destination=new File(Paths.document,PREFIX+id+extension);
   try{
     await new File(item.uri).copy(destination);
     if(!destination.exists||destination.size!==item.sizeBytes)
       throw Error('Copia incompleta');
     result.push({...item,uri:destination.uri});
     copiedBytes+=item.sizeBytes;
   }catch{
     try{if(destination.exists)destination.delete();}catch{}
     result.push(item);uncopied=true;
   }
 }
 return {items:result,uncopied};
}
export async function clearNativePendingMedia():Promise<void>{
 const raw=await Storage.getItem(KEY);
 if(raw){
   try{const stored=JSON.parse(raw) as Stored;
     if(Array.isArray(stored.items))for(const item of stored.items)removeStagedFile(item);
   }catch{}
 }
 await Storage.removeItem(KEY);
}


// Finalized voice is separate from the visual draft. No time-based eviction,
// signed URL or token. Keep the UUID across process recreation and retries.
type PendingVoice={id:string;uri:string;sizeBytes:number};
const VOICE_KEY='hn-v2-chat-voice-pending-v1:';
const validOwner=(actorId:string)=>/^member:[a-z0-9_-]{1,64}$/i.test(actorId);
const validId=(id:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id);
const voicePath=(actorId:string,id:string)=>new File(Paths.document,'hn-v2-chat-voice-pending-v1-'+actorId.replace(':','_')+'-'+id+'.m4a');
let voiceWrites:Promise<unknown>=Promise.resolve();
function withVoiceStorage<T>(work:()=>Promise<T>):Promise<T>{
 const next=voiceWrites.catch(()=>{}).then(work);voiceWrites=next;return next;
}
async function readPendingVoice(actorId:string):Promise<PendingVoice|null>{
 if(!validOwner(actorId))return null;
 const raw=await Storage.getItem(VOICE_KEY+actorId);if(!raw)return null;
 const row=JSON.parse(raw) as PendingVoice;
 if(!row||typeof row.id!=='string'||!validId(row.id)||!Number.isSafeInteger(row.sizeBytes)||row.sizeBytes<=0||row.sizeBytes>3_000_000||
    row.uri!==voicePath(actorId,row.id).uri)throw Error('No se pudo verificar la nota de voz guardada.');
 return row;
}
export function loadNativePendingVoice(actorId:string):Promise<PendingVoice|null>{
 return withVoiceStorage(async()=>{
  const row=await readPendingVoice(actorId);if(!row)return null;
  const file=new File(row.uri);
  if(!file.exists||file.size!==row.sizeBytes)throw Error('La nota de voz pendiente no está completa.');
  return row;
 });
}
export function preserveNativePendingVoice(actorId:string,id:string,uri:string,current:()=>boolean):Promise<PendingVoice>{
 return withVoiceStorage(async()=>{
  if(!validOwner(actorId)||!validId(id)||!current())throw Error('Selección de voz cancelada.');
  const prior=await readPendingVoice(actorId);
  if(prior&&prior.id!==id)throw Error('Primero recupera la nota de voz anterior.');
  const dest=voicePath(actorId,id);
  if(prior&&dest.exists&&dest.size===prior.sizeBytes)return prior;
  const source=new File(uri),sizeBytes=source.size;
  if(!source.exists||!Number.isSafeInteger(sizeBytes)||sizeBytes<=0||sizeBytes>3_000_000)
   throw Error('La nota de voz no está completa.');
  if(dest.exists){
   if(dest.size!==sizeBytes)throw Error('La copia de voz guardada no coincide.');
  }else{
   if(Paths.availableDiskSpace<sizeBytes+VIDEO_FREE_SPACE_RESERVE)throw Error('No hay espacio para guardar la nota de voz.');
   try{await source.copy(dest);}catch(error){try{if(dest.exists)dest.delete();}catch{}throw error;}
  }
  if(!dest.exists||dest.size!==sizeBytes)throw Error('La copia de voz quedó incompleta.');
  if(!current())throw Error('El acceso cambió.');
  const value={id,uri:dest.uri,sizeBytes};
  await Storage.setItem(VOICE_KEY+actorId,JSON.stringify(value));
  return value;
 });
}
export function clearNativePendingVoice(actorId:string,id:string):Promise<void>{
 return withVoiceStorage(async()=>{
  const row=await readPendingVoice(actorId);if(!row||row.id!==id)return;
  await Storage.removeItem(VOICE_KEY+actorId);
  try{const file=voicePath(actorId,id);if(file.exists)file.delete();}catch{}
 });
}
