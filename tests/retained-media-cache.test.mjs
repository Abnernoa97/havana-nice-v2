import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const source=readFileSync(new URL('../apps/pwa/src/services/retained-media-cache.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const base='https://worker.example';
const media={kind:'audio',key:'test-track',size:256,mime:'audio/mpeg',url:base+'/api/audio/media/'+'a'.repeat(32)};
function setup(){
 const index=new Map(),payload=new Map();let calls=0,partial=false;
 // Small asynchronous IndexedDB model for transaction completion and exact row isolation.
 function transaction(){
  let pending=0,scheduled=false,aborted=false;
  const tx={abort(){aborted=true;queueMicrotask(()=>tx.onabort?.());},objectStore(name){
   const rows=name==='index'?index:payload;
   return {
    get(key){return request(()=>rows.get(key));},
    getAll(){return request(()=>Array.from(rows.values()));},
    put(row,key){return request(()=>rows.set(key??row.id,row));},
    delete(key){return request(()=>rows.delete(key));}
   };
  }};
  function finish(){
   if(scheduled||pending||aborted)return;scheduled=true;
   queueMicrotask(()=>{scheduled=false;if(!pending&&!aborted)tx.oncomplete?.();});
  }
  function request(fn){
   const r={};pending++;
   queueMicrotask(()=>{if(!aborted){r.result=fn();r.onsuccess?.();}pending--;finish();});return r;
  }
  return tx;
 }
 const db={transaction,close(){}};
 const indexedDB={open(){const r={result:db};queueMicrotask(()=>r.onsuccess?.());return r;}};
 const exports={};
 runInNewContext(compiled,{exports,require:()=>({HAVANA_V2_DEV_API_BASE_URL:base}),URL,Date,Number,Map,Set,Promise,Error,TextEncoder,Blob,Uint8Array,ArrayBuffer,crypto:webcrypto,indexedDB,
  fetch:async()=>{calls++;return new Response(new Uint8Array(partial?255:256).fill(42),{headers:{'content-type':'audio/mpeg','content-length':'256'}});}});
 return {api:exports,index,payload,requests:()=>calls,partial:()=>{partial=true;}};
}
test('Complete private media is encrypted, reused across renewed grants and never shared across sessions',async()=>{
 const {api,index,payload,requests}=setup(),signal=new AbortController().signal;
 assert.equal(await api.retainPrivateMedia('member-one',media,signal),true);
 assert.equal(index.size,1);assert.equal(payload.size,1);
 const row=[...payload.values()][0];
 assert.equal(row.bytes.byteLength,272);
 assert.notDeepEqual(new Uint8Array(row.bytes).slice(0,256),new Uint8Array(256).fill(42));
 const renewed={...media,url:base+'/api/audio/media/'+'b'.repeat(32)};
 const blob=await api.readRetainedMedia('member-one',renewed);
 assert.ok(blob);assert.deepEqual(new Uint8Array(await blob.arrayBuffer()),new Uint8Array(256).fill(42));
 assert.equal(await api.readRetainedMedia('member-two',media),null);
 assert.equal(await api.retainPrivateMedia('member-one',renewed,signal),true);assert.equal(requests(),1);
 await api.clearRetainedMedia('member-one');assert.equal(index.size,0);assert.equal(payload.size,0);
 assert.equal(await api.readRetainedMedia('member-one',media),null);
});
test('Reject untrusted URLs, oversize files, incomplete downloads and cancellation before publishing a row',async()=>{
 const {api,index,payload,requests,partial}=setup(),signal=new AbortController().signal;
 for(const patch of [{url:'https://outside.example/api/audio/media/'+'a'.repeat(32)},{size:31*1024*1024},{mime:'text/html'}])
  assert.equal(await api.retainPrivateMedia('member-one',{...media,...patch},signal),false);
 const stop=new AbortController();stop.abort();
 assert.equal(await api.retainPrivateMedia('member-one',media,stop.signal),false);
 assert.equal(requests(),0);
 partial();assert.equal(await api.retainPrivateMedia('member-one',media,signal),false);
 assert.equal(index.size,0);assert.equal(payload.size,0);
});

 test('Offline identity reads verified bytes without retaining a grant or issuing a request',async()=>{
 const {api,requests}=setup(),signal=new AbortController().signal;
 const {url,...identity}=media;
 assert.equal(await api.retainPrivateMedia('member-one',media,signal),true);
 assert.ok(await api.readRetainedMediaByIdentity('member-one',identity));
 assert.equal(await api.readRetainedMediaByIdentity('member-two',identity),null);
 assert.equal(await api.readRetainedMediaByIdentity('member-one',{...identity,size:257}),null);
 assert.equal(await api.readRetainedMediaByIdentity('member-one',{...identity,mime:'text/html'}),null);
 assert.equal(await api.readRetainedMedia('member-one',{...media,url:'https://outside.example/file'}),null);
 const stop=new AbortController();stop.abort();
 assert.equal(await api.readRetainedMediaByIdentity('member-one',identity,stop.signal),null);
 assert.equal(await api.retainPrivateMedia('member-one',identity,signal),false);
 assert.equal(requests(),1);
 await api.clearRetainedMedia('member-one');
 assert.equal(await api.readRetainedMediaByIdentity('member-one',identity),null);
 });
