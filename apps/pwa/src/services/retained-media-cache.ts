// Disposable private media cache. No persisted bearer tokens or signed URLs.
// The UI never waits for a write and uses its established remote source on a miss.
import {HAVANA_V2_DEV_API_BASE_URL as API} from '@havana/shared';
export type RetainedMediaIdentity={kind:'audio'|'book'|'video';key:string;size:number;mime:string};
export type RetainedMedia=RetainedMediaIdentity&{url:string};
type Meta={id:string;scope:string;kind:RetainedMedia['kind'];bytes:number;at:number;until:number};
type Payload={iv:Uint8Array<ArrayBuffer>;bytes:ArrayBuffer;mime:string};
const DB='hn-v2-retained-media-v1',META='index',DATA='payload';
const limits={audio:{bytes:128*1024*1024,items:24,max:30*1024*1024,age:7*86400000},book:{bytes:96*1024*1024,items:40,max:5*1024*1024,age:48*3600000},video:{bytes:96*1024*1024,items:8,max:16*1024*1024,age:48*3600000}};
const mime={audio:new Set(['audio/mpeg','audio/mp4','audio/aac','audio/x-m4a','audio/wav','audio/wave']),book:new Set(['image/jpeg','image/png','image/webp','image/heic','image/heif']),video:new Set(['video/mp4','video/quicktime','video/webm'])};
let writing=false;
const epochs=new Map<string,number>();
const epoch=(token:string)=>epochs.get(token)||0;
function validIdentity(p:RetainedMediaIdentity):boolean{
 const limit=limits[p.kind];
 return !!limit&&(p.kind==='video'?/^(?:family:)?[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(p.key):/^[a-z0-9:-]{1,160}$/i.test(p.key))&&Number.isSafeInteger(p.size)&&p.size>0&&p.size<=limit.max&&mime[p.kind].has(p.mime);
}
export function validRetainedMedia(p:RetainedMedia):boolean{
 try{
  const url=new URL(p.url),base=new URL(API);
  if(!validIdentity(p)||url.origin!==base.origin||url.protocol!=='https:'||url.hash||url.username||url.password)return false;
  if(p.kind==='video'&&p.key.startsWith('family:'))return !url.search&&/^\/api\/family\/media\/[a-f0-9]{32}$/.test(url.pathname);
  if(p.kind==='video')return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(p.key)&&url.pathname==='/api/chat/media/'+p.key+'/file'&&
   [...url.searchParams.keys()].length===1&&!!url.searchParams.get('token');
  return !url.search&&
   (p.kind==='audio'?/^\/api\/audio\/media\/[a-f0-9]{32}$/:/^\/api\/book\/media\/[a-f0-9]{32}$/).test(url.pathname);
 }catch{return false;}
}
async function material(token:string){
 const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('hn-v2-retained-media-v1:'+token));
 const scope=Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,'0')).join('');
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 return {scope,key};
}
function open():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open(DB,1);
  r.onupgradeneeded=()=>{r.result.createObjectStore(META,{keyPath:'id'});r.result.createObjectStore(DATA);};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Cache blocked'));
 });
}
function done(tx:IDBTransaction):Promise<void>{
 return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);});
}
function req<T>(r:IDBRequest<T>):Promise<T>{
 return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
const idFor=(scope:string,p:RetainedMediaIdentity)=>scope+':'+p.kind+':'+p.key+':'+p.size;
const available=()=>typeof indexedDB!=='undefined'&&!!globalThis.crypto?.subtle;
export async function readRetainedMedia(token:string,p:RetainedMedia,signal?:AbortSignal):Promise<Blob|null>{
 if(!validRetainedMedia(p))return null;
 return readRetainedMediaByIdentity(token,p,signal);
}
// Local-only recovery: a previously authorized and verified file does not need
// an expiring network grant. The identity can never initiate a download.
export async function readRetainedMediaByIdentity(token:string,p:RetainedMediaIdentity,signal?:AbortSignal):Promise<Blob|null>{
 if(!token||!validIdentity(p)||!available()||signal?.aborted)return null;
 const generation=epoch(token);
 try{
  const {scope,key}=await material(token),id=idFor(scope,p),db=await open();
  let row:Meta|undefined,payload:Payload|undefined;
  try{
   const tx=db.transaction([META,DATA],'readonly');
   [row,payload]=await Promise.all([req<Meta|undefined>(tx.objectStore(META).get(id)),req<Payload|undefined>(tx.objectStore(DATA).get(id))]);
  }finally{db.close();}
  if(!row||row.scope!==scope||row.until<=Date.now()||row.bytes!==p.size+16||
   !payload||payload.mime!==p.mime||payload.iv?.byteLength!==12||payload.bytes?.byteLength!==row.bytes||
   signal?.aborted||generation!==epoch(token))return null;
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:payload.iv,additionalData:new TextEncoder().encode(id)},key,payload.bytes);
  if(bytes.byteLength!==p.size||signal?.aborted||generation!==epoch(token))return null;
  return new Blob([bytes],{type:p.mime});
 }catch{return null;}
}
export async function retainPrivateMedia(token:string,p:RetainedMedia,signal:AbortSignal):Promise<boolean>{
 if(writing||!token||!validRetainedMedia(p)||!available()||signal.aborted)return false;
 writing=true;const generation=epoch(token);
 const current=()=>!signal.aborted&&generation===epoch(token);
 try{
  const {scope,key}=await material(token),id=idFor(scope,p);
  if(!current())return false;
  const db=await open();
  try{
   const existing=await req<Meta|undefined>(db.transaction(META,'readonly').objectStore(META).get(id));
   if(existing&&existing.until>Date.now()&&existing.bytes===p.size+16)return true;
   if(!current())return false;
   // No range, no second player; only explicit optional work after the direct view.
   const response=await fetch(p.url,{signal,cache:'no-store',redirect:'error',credentials:'omit'});
   if(response.status!==200||response.headers.get('content-type')?.split(';')[0]!==p.mime||
      Number(response.headers.get('content-length'))!==p.size){void response.body?.cancel().catch(()=>{});return false;}
   const bytes=await response.arrayBuffer();
   if(!current()||bytes.byteLength!==p.size)return false;
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(id)},key,bytes);
   if(!current())return false;
   const tx=db.transaction([META,DATA],'readwrite'),meta=tx.objectStore(META),data=tx.objectStore(DATA),finished=done(tx);
   const now=Date.now(),limit=limits[p.kind];
   const all=meta.getAll(); // Metadata only, never all binary rows.
   all.onsuccess=()=>{
    if(!current()){tx.abort();return;}
    const live=(all.result as Meta[]).filter(r=>{
     if(r.id===id||r.until<=now){meta.delete(r.id);data.delete(r.id);return false;}
     return r.kind===p.kind;
    }).sort((a,b)=>a.at-b.at);
    let total=live.reduce((sum,r)=>sum+r.bytes,0),count=live.length;
    for(const row of live){
     if(total+encrypted.byteLength<=limit.bytes&&count+1<=limit.items)break;
     meta.delete(row.id);data.delete(row.id);total-=row.bytes;count--;
    }
    meta.put({id,scope,kind:p.kind,bytes:encrypted.byteLength,at:now,until:now+limit.age} satisfies Meta);
    data.put({iv,bytes:encrypted,mime:p.mime} satisfies Payload,id);
   };
   await finished;return current();
  }finally{db.close();}
 }catch{return false;}
 finally{writing=false;}
}
export async function clearRetainedMedia(token:string):Promise<void>{
 epochs.set(token,epoch(token)+1);
 if(!available())return;
 try{
  const {scope}=await material(token),db=await open();
  try{
   const tx=db.transaction([META,DATA],'readwrite'),meta=tx.objectStore(META),data=tx.objectStore(DATA),finished=done(tx);
   const all=meta.getAll();all.onsuccess=()=>{for(const row of all.result as Meta[])if(row.scope===scope){meta.delete(row.id);data.delete(row.id);}};
   await finished;
  }finally{db.close();}
 }catch{}
}
