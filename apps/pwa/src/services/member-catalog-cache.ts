import {MemberCatalogCache} from '@havana/shared';
const DB='havana-v2-member-catalogs-v1',STORE='lists',KEY='current';
function open():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB,1);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE);};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onblocked=()=>reject(Error('Cache blocked'));
 });
}
async function material(token:string){
 const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('havana-member-catalog-v1:'+token));
 return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}
type Row={iv:Uint8Array<ArrayBuffer>;payload:ArrayBuffer};
export const pwaCatalogCache=new MemberCatalogCache({
 async read(token){
  if(!globalThis.crypto?.subtle)return null;
  const db=await open();let row:Row|undefined;
  try{row=await new Promise<Row|undefined>((resolve,reject)=>{
   const tx=db.transaction(STORE,'readonly'),req=tx.objectStore(STORE).get(KEY);
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
  if(!row||row.iv?.byteLength!==12||!(row.payload instanceof ArrayBuffer)||row.payload.byteLength>4_000_016)return null;
  try{return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv},await material(token),row.payload)));}catch{return null;}
 },
 async write(token,value){
  let row:Row|null=null;
  if(value!==null){
   if(!globalThis.crypto?.subtle)return;
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const payload=await crypto.subtle.encrypt({name:'AES-GCM',iv},await material(token),new TextEncoder().encode(JSON.stringify(value)));
   if(payload.byteLength>4_000_016)return;
   row={iv,payload};
  }
  const db=await open();
  try{await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
   if(row)store.put(row,KEY);else store.delete(KEY);
   tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
 }
});
