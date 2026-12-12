// Private, bounded photo previews. R2 holds the confirmed upload, which may
// already be optimized WebP. Never persist a signed URL or raw session token.
import type {ChatMedia} from './chat-media-types';

export const CHAT_PREVIEW_MEMORY_LIMIT_BYTES=16*1024*1024;
export const CHAT_PREVIEW_DISK_LIMIT_BYTES=128*1024*1024;
export const CHAT_PREVIEW_DISK_MAX_ITEMS=320;
export const CHAT_PREVIEW_TTL_MS=14*24*60*60*1000;
const MAX_ITEM_BYTES=8*1024*1024;
const DB_NAME='havana-v2-chat-photo-previews';
const STORE='previews';
type Photo=Pick<ChatMedia,'assetId'|'sizeBytes'>;
type RecordValue={storedAt:number;lastUsed?:number;blob?:Blob;payload?:ArrayBuffer;iv?:Uint8Array<ArrayBuffer>;mime?:string};
const previewKeys=new Map<string,Promise<CryptoKey>>();
function previewKey(token:string):Promise<CryptoKey>{
 const previous=previewKeys.get(token);if(previous)return previous;
 const work=(async()=>{
  const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('havana-chat-preview-v2:'+token));
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 })();
 previewKeys.set(token,work);
 if(previewKeys.size>4)previewKeys.delete(previewKeys.keys().next().value!);
 return work;
}
const memory=new Map<string,Blob>();
let memoryBytes=0;
let databasePromise:Promise<IDBDatabase|null>|null=null;
let writes=0;

function memoryKey(token:string,media:Photo):string{
 return token+'|'+media.assetId+':'+media.sizeBytes;
}
export function peekChatPhotoPreview(token:string,media:Photo):Blob|null{
 const key=memoryKey(token,media),value=memory.get(key);
 if(!value)return null;
 // Refresh memory LRU without keeping any blob: URL alive.
 memory.delete(key);memory.set(key,value);
 return value;
}
export function rememberChatPhotoPreview(token:string,media:Photo,blob:Blob):void{
 if(blob.size<=0||blob.size>MAX_ITEM_BYTES)return;
 const key=memoryKey(token,media),old=memory.get(key);
 if(old){memory.delete(key);memoryBytes-=old.size;}
 memory.set(key,blob);memoryBytes+=blob.size;
 while(memoryBytes>CHAT_PREVIEW_MEMORY_LIMIT_BYTES){
  const eldest=memory.keys().next().value;
  if(eldest===undefined)break;
  const removed=memory.get(eldest);
  if(removed)memoryBytes-=removed.size;
  memory.delete(eldest);
 }
}
async function storageKey(token:string,media:Photo):Promise<string|null>{
 if(!token||!globalThis.crypto?.subtle)return null;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const scope=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 return scope+':'+media.assetId+':'+media.sizeBytes;
}
function openDatabase():Promise<IDBDatabase|null>{
 if(typeof indexedDB==='undefined')return Promise.resolve(null);
 if(databasePromise)return databasePromise;
 databasePromise=new Promise(resolve=>{
  try{
   const request=indexedDB.open(DB_NAME,1);
   request.onupgradeneeded=()=>{
    if(!request.result.objectStoreNames.contains(STORE))
     request.result.createObjectStore(STORE);
   };
   request.onsuccess=()=>{
    request.result.onversionchange=()=>{request.result.close();databasePromise=null;};
    resolve(request.result);
   };
   request.onerror=()=>resolve(null);
   request.onblocked=()=>resolve(null);
  }catch{resolve(null);}
 });
 return databasePromise;
}
function readFromStore(db:IDBDatabase,key:string):Promise<RecordValue|null>{
 return new Promise(resolve=>{
  try{
   const tx=db.transaction(STORE,'readonly');
   const request=tx.objectStore(STORE).get(key);
   request.onsuccess=()=>resolve(request.result??null);
   request.onerror=()=>resolve(null);
   tx.onabort=()=>resolve(null);
  }catch{resolve(null);}
 });
}
export async function loadChatPhotoPreview(token:string,media:Photo):Promise<Blob|null>{
 const inMemory=peekChatPhotoPreview(token,media);
 if(inMemory)return inMemory;
 try{
  const key=await storageKey(token,media);
  if(!key)return null;
  const db=await openDatabase();
  if(!db)return null;
  const record=await readFromStore(db,key);
  if(!record||Date.now()-record.storedAt>CHAT_PREVIEW_TTL_MS)return null;
  let blob=record.blob;
  if(record.payload&&record.iv&&record.mime){
   if(record.payload.byteLength>MAX_ITEM_BYTES+16)return null;
   const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},await previewKey(token),record.payload);
   blob=new Blob([raw],{type:record.mime});
  }
  if(!(blob instanceof Blob)||blob.size<=0||blob.size>MAX_ITEM_BYTES)return null;
  rememberChatPhotoPreview(token,media,blob);
  // Legacy rows remain readable; convert only the row actually viewed.
  if(record.blob)void storeChatPhotoPreview(token,media,blob);
  else if(Date.now()-(record.lastUsed??record.storedAt)>60_000)void touchPreview(db,key);
  return blob;
 }catch{return null;}
}
async function touchPreview(db:IDBDatabase,key:string):Promise<void>{
 try{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
  const request=store.get(key);
  request.onsuccess=()=>{
   const current=request.result as RecordValue|undefined;
   if(current&&Date.now()-current.storedAt<=CHAT_PREVIEW_TTL_MS)
    store.put({...current,lastUsed:Date.now()},key);
  };
 }catch{/* Cache maintenance is not part of rendering. */}
}
async function pruneOldPreviews(db:IDBDatabase):Promise<void>{
 try{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
  const entries:Array<{key:IDBValidKey;storedAt:number;lastUsed:number;bytes:number}>=[];
  store.openCursor().onsuccess=event=>{
   const cursor=(event.target as IDBRequest<IDBCursorWithValue|null>).result;
   if(cursor){
    const record=cursor.value as RecordValue;
    entries.push({key:cursor.key,storedAt:record?.storedAt??0,lastUsed:record?.lastUsed??record?.storedAt??0,bytes:record?.payload?.byteLength??record?.blob?.size??0});
    cursor.continue();return;
   }
   entries.sort((a,b)=>b.lastUsed-a.lastUsed);
   let bytes=0,count=0;
   for(const entry of entries){
    if(Date.now()-entry.storedAt>CHAT_PREVIEW_TTL_MS||
       ++count>CHAT_PREVIEW_DISK_MAX_ITEMS||
       (bytes+=entry.bytes)>CHAT_PREVIEW_DISK_LIMIT_BYTES)
      store.delete(entry.key);
   }
  };
 }catch{/* Browser storage is best effort. */}
}
export async function storeChatPhotoPreview(token:string,media:Photo,blob:Blob):Promise<void>{
 rememberChatPhotoPreview(token,media,blob);
 if(blob.size<=0||blob.size>MAX_ITEM_BYTES)return;
 try{
  const key=await storageKey(token,media);
  if(!key)return;
  const db=await openDatabase();
  if(!db)return;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=await crypto.subtle.encrypt({name:'AES-GCM',iv},await previewKey(token),await blob.arrayBuffer());
  await new Promise<void>(resolve=>{
   try{
    const tx=db.transaction(STORE,'readwrite');
    tx.objectStore(STORE).put({payload,iv,mime:blob.type,storedAt:Date.now()} satisfies RecordValue,key);
    tx.oncomplete=()=>resolve();
    tx.onerror=()=>resolve();
    tx.onabort=()=>resolve();
   }catch{resolve();}
  });
  if(++writes%6===0)void pruneOldPreviews(db);
 }catch{/* Quota/private mode failure must never block Chat photos. */}
}
