import * as cachePolicy from '../packages/shared/src/cache-policy.ts';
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
function setup(type='audio/mpeg'){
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
 runInNewContext(compiled,{exports,require:()=>({...cachePolicy,HAVANA_V2_DEV_API_BASE_URL:base}),URL,Date,Number,Map,Set,Promise,Error,TextEncoder,Blob,Uint8Array,ArrayBuffer,crypto:webcrypto,indexedDB,
  fetch:async()=>{calls++;return new Response(new Uint8Array(partial?255:256).fill(42),{headers:{'content-type':type,'content-length':'256'}});}});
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

test('Video cache only accepts complete member Chat bytes with a matching asset grant',async()=>{
 const {api,index,payload,requests}=setup('video/mp4'),signal=new AbortController().signal,key='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 const identity={kind:'video',key,size:256,mime:'video/mp4'};
 const video={...identity,url:base+'/api/chat/media/'+key+'/file?token=temporary'};
 for(const bad of [{...video,url:base+'/api/chat/media/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/file?token=temporary'},{...video,url:video.url+'&other=1'},{...video,size:17*1024*1024},{...video,url:video.url.replace('/file?','/poster?')}])
  assert.equal(await api.retainPrivateMedia('member',bad,signal),false);
 assert.equal(requests(),0);
 assert.equal(await api.retainPrivateMedia('member',video,signal),true);
 assert.ok(await api.readRetainedMediaByIdentity('member',identity));
 assert.equal(await api.readRetainedMediaByIdentity('other',identity),null);
 assert.doesNotMatch(JSON.stringify([...index.values()]),/temporary|https:/);
 assert.equal(payload.size,1);
 assert.equal(await api.retainPrivateMedia('member',{...video,url:video.url.replace('temporary','renewed')},signal),true);
 assert.equal(requests(),1);
});
test('PWA only retains completed member video playback; direct path and Admin remain independent',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const gallery=read('apps/pwa/src/features/chat/ChatMediaGallery.tsx');
 assert.match(gallery,/retainVideo=false/);
 assert.match(gallery,/onPlay=\{cancelSave\} onEnded=\{retainFinished\}/);
 assert.match(gallery,/video\.current\?\.ended/);
 assert.match(gallery,/if\(ready&&identity\)showLocal\(ready\);else setUrl\(signed\)/);
 assert.match(gallery,/if\(identity&&!navigator\.onLine\)/);
 assert.match(read('apps/pwa/src/features/chat/ChatTimeline.tsx'),/token=\{token\} retainVideo/);
 assert.doesNotMatch(read('apps/pwa/src/features/chat/AdminChatGeneral.tsx'),/retainVideo/);
});

test('Family video uses isolated identities within the existing shared video budget',async()=>{
 const {api,index,requests}=setup('video/mp4'),signal=new AbortController().signal;
 const key='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 const item={kind:'video',key:'family:'+key,size:256,mime:'video/mp4',url:base+'/api/family/media/'+'a'.repeat(32)};
 assert.equal(await api.retainPrivateMedia('member',item,signal),true);
 assert.ok(await api.readRetainedMediaByIdentity('member',item));
 assert.equal(await api.readRetainedMediaByIdentity('member',{...item,key}),null);
 assert.equal(await api.readRetainedMediaByIdentity('other',item),null);
 assert.equal(await api.retainPrivateMedia('member',{...item,url:item.url+'?token=unexpected'},signal),false);
 assert.equal(await api.retainPrivateMedia('member',{...item,url:base+'/api/chat/media/'+key+'/file?token=temporary'},signal),false);
 assert.equal(await api.retainPrivateMedia('member',{...item,url:item.url.replace(/a{32}$/,'b'.repeat(32))},signal),true);
 assert.equal(requests(),1);assert.equal(index.size,1);
 assert.doesNotMatch(JSON.stringify([...index.values()]),/https:/);
});
test('Family player retains only completed member videos and uses prepared local bytes on a real gesture',()=>{
 const gallery=readFileSync(new URL('../apps/pwa/src/features/family/FamilyMediaGallery.tsx',import.meta.url),'utf8');
 assert.match(gallery,/memberToken&&typeof sizeBytes==='number'/);
 assert.match(gallery,/onEnded=\{retainFinished\}/);
 assert.match(gallery,/ref\.current\?\.ended/);
 assert.match(gallery,/video\.src=ready\.current;setLocal\(ready\.current\)/);
 assert.match(gallery,/src=\{local\|\|file\}/);
 assert.match(gallery,/URL\.revokeObjectURL\(objectUrl\)/);
});

test('O4 original cache budgets remain platform-specific, no transfer or storage format changes',()=>{
 const {NATIVE_CACHE_POLICY:n,PWA_PRIVATE_IMAGE_POLICY:p,PWA_RETAINED_MEDIA_POLICY:w,NATIVE_CACHE_FREE_RESERVE:f}=cachePolicy;
 const m=1024*1024,d=86400000;
 assert.equal(f,256*m);
 assert.deepEqual(n,{chatPhoto:{originalMax:100*m,budget:512*m,partialTtl:d},memberJpeg:{budget:64*m,items:80,max:1500000,age:2*d},story:{budget:32*m,items:24,max:1500000},audio:{budget:256*m,items:40,max:30*m,age:7*d}});
 assert.deepEqual(p,{items:360,bytes:96*m,max:1500000,hot:28,age:2*d});
 assert.deepEqual(w,{audio:{bytes:128*m,items:24,max:30*m,age:7*d},book:{bytes:96*m,items:40,max:5*m,age:2*d},video:{bytes:96*m,items:8,max:16*m,age:2*d}});
});

test('O4.2 damaged encrypted media is never exposed, never fetched by a local-only read, and valid rows remain reusable',async()=>{
 const {api,index,payload,requests}=setup(),signal=new AbortController().signal;
 assert.equal(await api.retainPrivateMedia('member-one',media,signal),true);
 const [id,row]=[...index.entries()][0],original=payload.get(id);
 const {url,...identity}=media;
 for(const bad of [{...original,iv:new Uint8Array(11)},{...original,bytes:original.bytes.slice(0,-1)},{...original,mime:'text/html'},{...original,bytes:new Uint8Array(original.bytes.byteLength).buffer}]){
  payload.set(id,bad);
  assert.equal(await api.readRetainedMediaByIdentity('member-one',identity),null);
 }
 payload.set(id,original);index.set(id,{...row,bytes:row.bytes-1});
 assert.equal(await api.readRetainedMediaByIdentity('member-one',identity),null);
 index.set(id,row);
 assert.equal((await api.readRetainedMediaByIdentity('member-one',identity))?.size,256);
 assert.equal(requests(),1);
 assert.equal(cachePolicy.CACHE_GCM_TAG_BYTES,16);
 assert.equal(cachePolicy.CACHE_GCM_IV_BYTES,12);
});
