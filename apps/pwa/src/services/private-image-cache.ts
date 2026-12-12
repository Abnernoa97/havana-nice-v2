// A small, encrypted, per-musician image cache for iPhone PWA only.
// Never store grants, credentials or unencrypted private R2 media in IndexedDB.
// The encryption key is derived in memory from the existing authorized session.
import {PWA_PRIVATE_IMAGE_POLICY} from '@havana/shared';
const DB_NAME='havana-v2-private-images-v1';
const STORE='images';
const MAX_ENTRIES=PWA_PRIVATE_IMAGE_POLICY.items;
const MAX_BYTES=PWA_PRIVATE_IMAGE_POLICY.bytes;
const MAX_ITEM_BYTES=PWA_PRIVATE_IMAGE_POLICY.max;
type Row={id:string;iv:Uint8Array<ArrayBuffer>;payload:ArrayBuffer;mime:string;expiresAt:number;size:number;updatedAt:number};
type Hot={blob:Blob;expiresAt:number;usedAt:number};
const hot=new Map<string,Hot>();
const MAX_HOT=PWA_PRIVATE_IMAGE_POLICY.hot;
let dbPromise:Promise<IDBDatabase|null>|undefined;
let writes=0;
let pruning=false;
const generations=new Map<string,number>();
const generation=(token:string)=>generations.get(token)||0;
const keys=new Map<string,Promise<{prefix:string;key:CryptoKey}>>();
const available=()=>typeof indexedDB!=='undefined'&&typeof crypto!=='undefined'&&!!crypto.subtle;
function open():Promise<IDBDatabase|null>{
 if(!available())return Promise.resolve(null);
 if(dbPromise)return dbPromise;
 dbPromise=new Promise(resolve=>{
  try{
   const request=indexedDB.open(DB_NAME,1);
   request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:'id'});};
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>resolve(null);
   request.onblocked=()=>resolve(null);
  }catch{resolve(null);}
 });
 return dbPromise;
}
function material(token:string):Promise<{prefix:string;key:CryptoKey}>{
 const previous=keys.get(token);if(previous)return previous;
 const job=(async()=>{
  const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('havana-private-photo-v1:'+token));
  const prefix=Array.from(new Uint8Array(raw)).map(n=>n.toString(16).padStart(2,'0')).join('');
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
  return {prefix,key};
 })();
 keys.set(token,job);
 if(keys.size>4)keys.delete(keys.keys().next().value!);
 return job;
}
function hotKey(token:string,id:string){return token+'\u0000'+id;}
function remember(token:string,id:string,blob:Blob,expiresAt:number){
 const key=hotKey(token,id);
 hot.delete(key);hot.set(key,{blob,expiresAt,usedAt:Date.now()});
 while(hot.size>MAX_HOT)hot.delete(hot.keys().next().value!);
}
function request<T>(db:IDBDatabase,mode:IDBTransactionMode,make:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T|null>{
 return new Promise(resolve=>{
  try{
   const r=make(db.transaction(STORE,mode).objectStore(STORE));
   r.onsuccess=()=>resolve(r.result??null);
   r.onerror=()=>resolve(null);
  }catch{resolve(null);}
 });
}
export async function readPrivateImage(token:string|undefined,id:string):Promise<Blob|null>{
 if(!token||!id)return null;
 const epoch=generation(token);
 const name=hotKey(token,id),now=Date.now(),warm=hot.get(name);
 if(warm){
  if(warm.expiresAt>now){warm.usedAt=now;return warm.blob;}
  hot.delete(name);
 }
 if(!available())return null;
 try{
  const db=await open();if(!db)return null;
  const {prefix,key}=await material(token);
  const row=await request<Row>(db,'readonly',store=>store.get(prefix+':'+id));
  if(!row)return null;
  if(row.expiresAt<=Date.now()){
   void request(db,'readwrite',store=>store.delete(prefix+':'+id));return null;
  }
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv},key,row.payload);
  const blob=new Blob([bytes],{type:row.mime});
  if(generation(token)!==epoch||row.expiresAt<=Date.now()||!blob.size||blob.size>MAX_ITEM_BYTES)return null;
  remember(token,id,blob,row.expiresAt);
  return blob;
 }catch{return null;}
}
async function prune(db:IDBDatabase){
 if(pruning)return;pruning=true;
 try{
  // Traverse one record at a time; never materialize a 96 MiB blob array.
  const rows=await new Promise<Array<Pick<Row,'id'|'expiresAt'|'updatedAt'|'size'>>>(resolve=>{
   const list:Array<Pick<Row,'id'|'expiresAt'|'updatedAt'|'size'>>=[];
   const tx=db.transaction(STORE,'readonly'),cursor=tx.objectStore(STORE).openCursor();
   cursor.onsuccess=()=>{const item=cursor.result;if(!item)return;
    const r=item.value as Row;list.push({id:r.id,expiresAt:r.expiresAt,updatedAt:r.updatedAt,size:r.size});item.continue();};
   tx.oncomplete=()=>resolve(list);tx.onerror=()=>resolve([]);tx.onabort=()=>resolve([]);
  });
  const expired=rows.filter(r=>r.expiresAt<=Date.now());
  const live=rows.filter(r=>r.expiresAt>Date.now()).sort((a,b)=>a.updatedAt-b.updatedAt);
  let bytes=live.reduce((n,r)=>n+r.size,0),count=live.length;
  for(const row of live){if(count<=MAX_ENTRIES&&bytes<=MAX_BYTES)break;expired.push(row);count--;bytes-=row.size;}
  // Re-check version inside the delete transaction: a newer write may have
  // replaced the entry since this sweep began.
  for(const row of expired)await new Promise<void>(resolve=>{
   const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),get=store.get(row.id);
   get.onsuccess=()=>{if(get.result?.updatedAt===row.updatedAt)store.delete(row.id);};
   tx.oncomplete=()=>resolve();tx.onerror=()=>resolve();tx.onabort=()=>resolve();
  });
 }catch{/* An unavailable or low-storage Safari DB must not block the image. */}
 finally{pruning=false;}
}
export async function storePrivateImage(token:string|undefined,id:string,blob:Blob,expiresAt:number):Promise<void>{
 if(!token||!id||!blob.size||blob.size>MAX_ITEM_BYTES||!blob.type.startsWith('image/'))return;
 const epoch=generation(token);
 const until=Math.min(expiresAt,Date.now()+PWA_PRIVATE_IMAGE_POLICY.age);
 if(until<=Date.now())return;
 remember(token,id,blob,until);
 if(!available())return;
 try{
  const db=await open();if(!db)return;
  const {prefix,key}=await material(token),iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,await blob.arrayBuffer());
  if(generation(token)!==epoch||until<=Date.now())return;
  await request(db,'readwrite',s=>s.put({
   id:prefix+':'+id,iv,payload,mime:blob.type,expiresAt:until,size:payload.byteLength,updatedAt:Date.now()
  } satisfies Row));
  if(++writes%12===0)void prune(db);
 }catch{/* Never delay image display for storage failure. */}
}
export async function deletePrivateImage(token:string|undefined,id:string):Promise<void>{
 if(!token||!id)return;
 hot.delete(hotKey(token,id));
 if(!available())return;
 try{
  const db=await open();if(!db)return;
  const {prefix}=await material(token);
  await request(db,'readwrite',s=>s.delete(prefix+':'+id));
 }catch{}
}
export async function clearPrivateImagesForToken(token:string|undefined):Promise<void>{
 if(!token)return;
 generations.set(token,generation(token)+1);
 for(const k of hot.keys())if(k.startsWith(token+'\u0000'))hot.delete(k);
 if(!available())return;
 try{
  const db=await open();if(!db)return;
  const {prefix}=await material(token);
  const all=await request<IDBValidKey[]>(db,'readonly',s=>s.getAllKeys());
  for(const key of all||[])if(typeof key==='string'&&key.startsWith(prefix+':'))
   await request(db,'readwrite',s=>s.delete(key));
  keys.delete(token);
 }catch{}
}
