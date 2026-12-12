import {type ChatMessage,type ChatSession,type LocalChatHistory} from '@havana/shared';

export interface LocalChatState {
  session: ChatSession;
  outbox: ChatMessage[];
  draft?: string;
  // Preserve the target of an interrupted edit, not just the edited text.
  editing?: ChatMessage | null;
  beforeEdit?: { draft:string; replyTo:ChatMessage|null } | null;
}
// Existing IndexedDB name intentionally retained for already-installed PWAs.
// Renaming it without a tested data migration would strand sessions/drafts.
const DB = 'havana-nice-v2-lab';
const STORE = 'chat';
const KEY = 'offline-outbox-v1';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function loadLocalChat(): Promise<LocalChatState | null> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}
export async function saveLocalChat(value: LocalChatState | null): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      if (value) tx.objectStore(STORE).put(value, KEY);
      else tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}


// Same database, separate key. Encrypt using the existing session in memory.
const HISTORY_KEY='confirmed-history-v1';
type EncryptedHistory={iv:Uint8Array<ArrayBuffer>;payload:ArrayBuffer};
async function localHistoryKey(token:string):Promise<CryptoKey>{
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('havana-chat-history-v1:'+token));
 return crypto.subtle.importKey('raw',digest,'AES-GCM',false,['encrypt','decrypt']);
}
export async function loadLocalChatHistory(token:string):Promise<unknown>{
 try{
  if(!globalThis.crypto?.subtle)return null;
  const db=await database();
  let row:EncryptedHistory|null;
  try{
   row=await new Promise<EncryptedHistory|null>((resolve,reject)=>{
    const tx=db.transaction(STORE,'readonly');
    const request=tx.objectStore(STORE).get(HISTORY_KEY);
    request.onsuccess=()=>resolve(request.result??null);request.onerror=()=>reject(request.error);
    tx.onabort=()=>reject(tx.error);
   });
  }finally{db.close();}
  if(!row||!(row.payload instanceof ArrayBuffer)||row.payload.byteLength>1_000_016||row.iv?.byteLength!==12)return null;
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv},await localHistoryKey(token),row.payload);
  return JSON.parse(new TextDecoder().decode(bytes));
 }catch{return null;}
}
export async function saveLocalChatHistory(value:LocalChatHistory|null,token?:string):Promise<void>{
 try{
  let row:EncryptedHistory|null=null;
  if(value){
   if(!token||!globalThis.crypto?.subtle)return;
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const payload=await crypto.subtle.encrypt({name:'AES-GCM',iv},await localHistoryKey(token),new TextEncoder().encode(JSON.stringify(value)));
   if(payload.byteLength>1_000_016)return;
   row={iv,payload};
  }
  const db=await database();
  try{
   await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
    if(row)store.put(row,HISTORY_KEY);else store.delete(HISTORY_KEY);
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
   });
  }finally{db.close();}
 }catch{/* Cache unavailable: continue with existing online Chat. */}
}
