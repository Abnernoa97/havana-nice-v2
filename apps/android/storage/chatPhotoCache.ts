import {File,Paths} from 'expo-file-system';
import {NATIVE_CACHE_POLICY,NATIVE_CACHE_FREE_RESERVE,type ChatMessage} from '@havana/shared';
type Media=NonNullable<ChatMessage['media']>;

const MAX_ORIGINAL_IMAGE_BYTES=NATIVE_CACHE_POLICY.chatPhoto.originalMax;
const pendingPhotos=new Map<string,Promise<string>>();
// Keep verified originals only; no eviction of drafts or other app files.
// No up-front allocation. The established transient cache remains the fallback.
const PERSISTENT_BUDGET=NATIVE_CACHE_POLICY.chatPhoto.budget;
const FREE_RESERVE=NATIVE_CACHE_FREE_RESERVE;
const PERSISTENT_PREFIX='hn-v2-chat-retained-v1-';
let retainedBytes:number|undefined;
const ownerScope=(actorId:string)=>/^[A-Za-z0-9:_-]{1,64}$/.test(actorId)?
 actorId.replace(/_/g,'_u').replace(/:/g,'_c'):'';
function reservePersistentPhoto(bytes:number):boolean{
 try{
  if(!Number.isSafeInteger(bytes)||bytes<=0||Paths.availableDiskSpace<bytes+FREE_RESERVE)return false;
  if(retainedBytes===undefined){
   retainedBytes=Paths.document.list().reduce((sum,entry)=>
    sum+(entry instanceof File&&entry.name.startsWith(PERSISTENT_PREFIX)?entry.size||0:0),0);
  }
  if(retainedBytes+bytes>PERSISTENT_BUDGET)return false;
  retainedBytes+=bytes;return true;
 }catch{return false;}
}
function releasePersistentReservation(bytes:number){
 if(retainedBytes!==undefined)retainedBytes=Math.max(0,retainedBytes-bytes);
}
const PARTIAL_TRANSFER_TTL=NATIVE_CACHE_POLICY.chatPhoto.partialTtl;
let lastPartialTransferSweep=0;
let lastTransferStamp=0;
function nextTransferStamp(){
 lastTransferStamp=Math.max(Date.now(),lastTransferStamp+1);
 return lastTransferStamp;
}

// Only remove incomplete V2 photo downloads that are at least a day old.
// Do not evict verified original photographs, drafts or other app caches.
function pruneAbandonedPhotoTransfers(){
 const now=Date.now();
 if(now-lastPartialTransferSweep<PARTIAL_TRANSFER_TTL)return;
 lastPartialTransferSweep=now;
 try{
  for(const entry of Paths.cache.list()){
   if(!(entry instanceof File)||!/^hn-v2-photo-transfer-[0-9a-f-]+-[0-9]+\.part$/.test(entry.name))continue;
   const modified=entry.modificationTime;
   if(modified!==null&&modified<=now-PARTIAL_TRANSFER_TTL){
    try{entry.delete();}catch{/* Cache cleanup is best effort. */}
   }
  }
 }catch{/* No cache permission or directory? Preserve Chat availability. */}
}

const identifier=(value:string)=>value.replace(/[^0-9a-f-]/gi,'').slice(0,36);
const legacyPhotoPath=(media:Media)=>{const ext=media.mimeType==='image/png'?'png':media.mimeType==='image/webp'?'webp':media.mimeType==='image/heic'||media.mimeType==='image/heif'?'heic':'jpg';return new File(Paths.cache,'hn-v2-chat-photo-'+identifier(media.assetId)+'-'+media.sizeBytes+'.'+ext);};
function persistentPhotoPath(media:Media,actorId:string):File|null{
 const owner=ownerScope(actorId);
 if(!owner)return null;
 return new File(Paths.document,PERSISTENT_PREFIX+owner+'--'+legacyPhotoPath(media).name);
}
export function photoPath(media:Media,actorId=''):File{
 try{
  const kept=persistentPhotoPath(media,actorId);
  if(kept?.exists&&kept.size===media.sizeBytes)return kept;
 }catch{/* Keep the previous fast path available. */}
 return legacyPhotoPath(media);
}
async function commitVerifiedPhoto(media:Media,source:File,actorId:string):Promise<string>{
 let kept:File|null=null;
 try{kept=persistentPhotoPath(media,actorId);}catch{}
 if(kept&&reservePersistentPhoto(media.sizeBytes)){
  let retained=false;
  try{
   if(kept.exists){
    if(kept.size===media.sizeBytes){releasePersistentReservation(media.sizeBytes);retained=true;return kept.uri;}
   }else{
    await source.move(kept);
    if(kept.exists&&kept.size===media.sizeBytes){retained=true;return kept.uri;}
   }
  }catch{/* A storage failure must not change the established cache path. */}
  finally{if(!retained)releasePersistentReservation(media.sizeBytes);}
 }
 const cached=legacyPhotoPath(media);
 if(cached.exists&&cached.size===media.sizeBytes)return cached.uri;
 if(cached.exists)cached.delete();
 if(!source.exists||source.size!==media.sizeBytes)throw Error('No se recibió la fotografía completa');
 await source.move(cached);
 if(!cached.exists||cached.size!==media.sizeBytes)throw Error('No se verificó la fotografía original');
 return cached.uri;
}

// The private app cache is best effort: no Google credentials, device tokens or
// private signed URLs are persisted. Complete originals are atomic on disk.
// A failed/partial download is NEVER opened as a photograph.
export async function cacheWholePhoto(media:Media,remoteUrl:string,actorId=''){
 if(media.sizeBytes<=0||media.sizeBytes>MAX_ORIGINAL_IMAGE_BYTES)
  throw Error('Fotografía no admitida');
 const key=actorId+'|'+identifier(media.assetId)+':'+media.sizeBytes;
 const existing=pendingPhotos.get(key);
 if(existing)return existing;
 const work=(async()=>{
  const cached=photoPath(media,actorId);
  if(cached.exists&&cached.size===media.sizeBytes)return cached.uri;
  if(cached.exists)cached.delete();
  pruneAbandonedPhotoTransfers();
  const temporary=new File(Paths.cache,'hn-v2-photo-transfer-'+identifier(media.assetId)+'-'+nextTransferStamp()+'.part');
  try{
   const finished=await File.downloadFileAsync(remoteUrl,temporary,{idempotent:true});
   if(!finished.exists||finished.size!==media.sizeBytes)
    throw Error('No se recibió la fotografía completa');
   return await commitVerifiedPhoto(media,finished,actorId);
  }catch(error){
   if(temporary.exists&&temporary.name.startsWith('hn-v2-photo-transfer-'))temporary.delete();
   throw error;
  }
 })();
 pendingPhotos.set(key,work);
 try{return await work;}
 finally{if(pendingPhotos.get(key)===work)pendingPhotos.delete(key);}
}


// Seed only a server-confirmed sender photo; preserve the selected original.
export async function seedConfirmedNativePhoto(media:Media,uri:string,actorId=''):Promise<void>{
 if(media.kind!=='photo'||media.sizeBytes<=0||media.sizeBytes>10*1024*1024)return;
 const key=actorId+'|'+identifier(media.assetId)+':'+media.sizeBytes;
 if(pendingPhotos.has(key))return;
 const work=(async()=>{
  const cached=photoPath(media,actorId);
  if(cached.exists&&cached.size===media.sizeBytes)return cached.uri;
  if(cached.exists)cached.delete();
  const source=new File(uri);
  if(!source.exists||source.size!==media.sizeBytes)throw Error('Original no disponible');
  const temporary=new File(Paths.cache,'hn-v2-photo-transfer-'+identifier(media.assetId)+'-'+nextTransferStamp()+'.part');
  try{
   await source.copy(temporary);
   if(!temporary.exists||temporary.size!==media.sizeBytes)throw Error('Copia incompleta');
   return await commitVerifiedPhoto(media,temporary,actorId);
  }finally{if(temporary.exists&&temporary.name.startsWith('hn-v2-photo-transfer-'))try{temporary.delete();}catch{}}
 })();
 pendingPhotos.set(key,work);
 try{await work;}catch{/* Already committed on R2. */}
 finally{if(pendingPhotos.get(key)===work)pendingPhotos.delete(key);}
}
