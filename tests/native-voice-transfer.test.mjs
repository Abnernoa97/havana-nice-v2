import test from 'node:test';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runNativeTransferStep,transferNativeVisualBatch} from '../apps/android/features/chat/native-media-transfer.ts';
import {transferNativeVoice} from '../apps/android/features/chat/native-voice-transfer.ts';
const id='00000000-0000-4000-8000-000000000001';
const ready={id,ready:true,multipart:false};
test('Voice uploads once then confirms server seq',async()=>{
 const calls=[];
 const result=await transferNativeVoice(id,{start:async()=>{calls.push('start');return {...ready,ready:false};},put:async()=>{calls.push('put');},send:async()=>{calls.push('send');return {seq:9};}});
 assert.deepEqual(result,{id,seq:9});assert.deepEqual(calls,['start','put','send']);
});
test('Retry of an already uploaded voice skips bytes and reuses same UUID',async()=>{
 const result=await transferNativeVoice(id,{start:async()=>ready,put:async()=>assert.fail('duplicate upload'),send:async()=>({seq:9})});
 assert.deepEqual(result,{id,seq:9});
});
test('Hung upload aborts at deadline; late completion cannot publish',async()=>{
 let signal,resolve,sends=0;
 const task=transferNativeVoice(id,{start:async()=>({...ready,ready:false}),put:s=>{signal=s;return new Promise(r=>{resolve=r;});},send:async()=>{sends++;return {seq:9};}},20);
 await assert.rejects(task,/tardó demasiado/);assert.equal(signal.aborted,true);resolve();await new Promise(r=>setImmediate(r));assert.equal(sends,0);
});
test('Session cancellation prevents late send',async()=>{
 const owner=new AbortController();let resolve;
 const task=transferNativeVoice(id,{start:()=>new Promise(r=>{resolve=r;}),put:async()=>assert.fail(),send:async()=>assert.fail()},500,owner.signal);
 owner.abort();await assert.rejects(task,/acceso cambió/);resolve(ready);
});
test('Reject mismatched UUID and unconfirmed seq',async()=>{
 await assert.rejects(transferNativeVoice(id,{start:async()=>({...ready,id:'wrong'}),put:async()=>assert.fail(),send:async()=>assert.fail()}),/no coincide/);
 await assert.rejects(transferNativeVoice(id,{start:async()=>ready,put:async()=>assert.fail(),send:async()=>({seq:0})}),/confirmar/);
});

test('Voice draft belongs to the session controller; the text composer does not depend on voiceSending',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const hook=read('apps/android/features/chat/useNativeChatMediaUpload.ts');
 const voice=hook.slice(hook.indexOf(' async function sendVoice'),hook.indexOf(' async function sendSelectedMedia'));
 const view=read('apps/android/features/chat/NativeChatSurface.tsx');
 const recorder=read('apps/android/features/chat/NativeChatVoiceRecorder.tsx');
 const transport=read('apps/android/services/native-chat-r2-upload.ts');
 assert.match(voice,/voiceRef\.current=item;setVoiceDraft\(item\)/);
 assert.doesNotMatch(voice,/setMediaUploading/);
 assert.match(voice,/mediaUploadBusy\.current=true;setVoiceSending\(true\)/);
 assert.match(voice,/finally\{[\s\S]*?voiceRequest.current===ctl\)\{if\(ownsMediaLock\)mediaUploadBusy.current=false/);
 assert.match(hook,/voiceRequest\.current\?\.abort\(\)/);
 assert.match(view,/sendVoice\(voiceDraft\.uri,voiceDraft\.id\)/);
 assert.match(view,/selectedMedia.length&&!editing&&!mediaUploading\?void sendSelectedMedia\(\):send\(\)/);
 assert.match(view,/disabled=\{savingEdit\|\|\(!editing&&!mediaUploading&&selectedMedia.length>0&&voiceSending\)/);
 assert.doesNotMatch(recorder,/setPending/);
 assert.match(transport,/if\(picked\.kind==='audio'\)\{/);
 assert.match(transport,/put:signal=>nativePut\(file,base\+'\/content'/);
 const binary=read('apps/android/services/native-chat-binary-upload.ts');
 assert.match(binary,/createUploadTask\(url/);
 assert.match(binary,/signal\}:\{\}/);
 assert.match(transport,/\},25_000,ownerSignal\)/);
});


test('Home does not open a blocking profile-check modal on slow network',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('apps/android/app/NativeMemberHome.tsx'),/Modal visible=\{mustAdd\|\|profileOpen\}/);
 assert.match(read('apps/android/features/profile/useNativeMemberProfile.ts'),/8000/);
});


test('Two photos prepare concurrently but publish in selection order; mixed kinds are isolated',async()=>{
 const items=[{id:'a',kind:'photo',sizeBytes:10},{id:'b',kind:'photo',sizeBytes:10},{id:'c',kind:'video',sizeBytes:20},{id:'d',kind:'photo',sizeBytes:10}];
 const events=[],progress=[];let active=0,peak=0;
 await transferNativeVisualBatch(items,{
  prepare:async(item,report)=>{active++;peak=Math.max(peak,active);events.push('prepare:'+item.id);await new Promise(r=>setTimeout(r,item.id==='a'?12:1));report(item.sizeBytes);active--;return {publish:async()=>{events.push('publish:'+item.id);return {id:item.id,seq:events.length};}};},
  confirmed:item=>{events.push('confirm:'+item.id);},progress:n=>progress.push(n),
 },new AbortController().signal);
 assert.equal(peak,2);assert.deepEqual(events.filter(e=>e.startsWith('publish:')),['publish:a','publish:b','publish:c','publish:d']);
 assert.ok(events.indexOf('prepare:c')>events.indexOf('confirm:b'));
 assert.ok(progress.every((n,i)=>i===0||n>=progress[i-1]));assert.equal(progress.at(-1),100);
});
test('Failed first photo never publishes its later sibling and waits for sibling settlement',async()=>{
 const events=[];const items=['a','b'].map(id=>({id,kind:'photo',sizeBytes:1}));
 await assert.rejects(transferNativeVisualBatch(items,{
  prepare:async(item)=>{if(item.id==='a')throw Error('network');await new Promise(r=>setTimeout(r,8));events.push('settled:b');return {publish:async()=>{assert.fail('published out of order');}};},
  confirmed:()=>assert.fail(),progress:()=>{},
 },new AbortController().signal),/network/);assert.deepEqual(events,['settled:b']);
});
test('Bounded native stage rejects an unresponsive network and aborts its signal',async()=>{
 let signal;await assert.rejects(runNativeTransferStep('Subir',10,s=>{signal=s;return new Promise(()=>{});}),/Subir: la conexión tardó demasiado/);assert.equal(signal.aborted,true);
});
test('Cancellation prevents unconfirmed visual files from being published',async()=>{
 const ctl=new AbortController(),items=[{id:'a',kind:'photo',sizeBytes:1}];
 await assert.rejects(transferNativeVisualBatch(items,{prepare:async()=>{ctl.abort();return {publish:async()=>assert.fail()};},confirmed:()=>assert.fail(),progress:()=>{}},ctl.signal),/cancelado/);
});
test('Only real acknowledged sequences replace immediate local pending mosaics',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const view=read('apps/android/features/chat/NativeChatSurface.tsx');
 const timeline=read('apps/android/features/chat/NativeChatTimeline.tsx');
 const controller=read('apps/android/features/chat/useNativeChatController.ts');
 const upload=read('apps/android/features/chat/useNativeChatMediaUpload.ts');
 assert.match(view,/selectedMedia.filter\(item=>!committed.has\(item.id\)\)/);
 assert.match(timeline,/ListHeaderComponent=\{pendingUploading\?[\s\S]*?onCancel=\{onCancelPending\}\/>:undefined\}/);
 assert.match(controller,/confirmMediaMessage\(media:NonNullable/);
 assert.match(upload,/confirmMediaMessage\(media,result.seq\)/);
 assert.match(upload,/confirmUploadedMedia\(item.id\)/);
});


test('Adjacent videos overlap preparation but never publish out of order',async()=>{
 const items=['a','b'].map(id=>({id,kind:'video',sizeBytes:10}));
 const events=[];let releaseFirst,releaseSecond;
 const first=new Promise(r=>{releaseFirst=r;});
 const second=new Promise(r=>{releaseSecond=r;});
 const task=transferNativeVisualBatch(items,{
  prepare:async(item,report)=>{
   events.push('prepare:'+item.id);
   await (item.id==='a'?first:second);report(item.sizeBytes);
   return {publish:async()=>{events.push('publish:'+item.id);return {id:item.id,seq:item.id==='a'?1:2};}};
  },confirmed:item=>events.push('confirm:'+item.id),progress:()=>{}
 },new AbortController().signal);
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(events,['prepare:a','prepare:b']);
 releaseSecond();await new Promise(r=>setImmediate(r));
 assert.deepEqual(events,['prepare:a','prepare:b']);
 releaseFirst();await task;
 assert.deepEqual(events,['prepare:a','prepare:b','publish:a','confirm:a','publish:b','confirm:b']);
});

test('ABC: finalized voice persists before R2, is actor-isolated, recoverable and removed only after confirmation/discard',async()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const code=ts.transpileModule(read('apps/android/storage/chatPendingMedia.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const root='file:///document',source='file:///cache/mic.m4a',files=new Map([[source,256]]),rows=new Map(),calls=[];
 class File{
  constructor(path,name){this.uri=name===undefined?path:path.uri+'/'+name;}
  get exists(){return files.has(this.uri);}get size(){return files.get(this.uri)||0;}
  async copy(to){calls.push('copy');files.set(to.uri,this.size);}
  delete(){calls.push('delete');files.delete(this.uri);}
 }
 const Storage={getItem:async key=>rows.get(key)||null,setItem:async(key,v)=>{calls.push('commit');rows.set(key,v);},removeItem:async key=>{calls.push('remove');rows.delete(key);}};
 const exports={};runInNewContext(code,{exports,require:n=>n==='expo-file-system'?{File,Paths:{document:{uri:root},availableDiskSpace:1024**3}}:n==='expo-sqlite/kv-store'?{__esModule:true,default:Storage}:{CHAT_MEDIA_MAX_PER_SEND:5,validateChatMediaSelection:()=>null},Date,Number,Promise,Map,Set,JSON,Error});
 const draft=await exports.preserveNativePendingVoice('member:fer',id,source,()=>true);
 assert.deepEqual(calls,['copy','commit']);assert.ok(files.has(source));assert.ok(files.has(draft.uri));
 assert.equal((await exports.loadNativePendingVoice('member:fer')).id,id);
 assert.equal(await exports.loadNativePendingVoice('member:noa'),null);
 assert.equal((await exports.preserveNativePendingVoice('member:fer',id,draft.uri,()=>true)).uri,draft.uri);
 assert.deepEqual(calls,['copy','commit']);
 await exports.clearNativePendingVoice('member:noa',id);assert.ok(files.has(draft.uri));
 await exports.clearNativePendingVoice('member:fer',id);assert.deepEqual(calls,['copy','commit','remove','delete']);
 assert.ok(files.has(source));assert.equal(await exports.loadNativePendingVoice('member:fer'),null);
 const hook=read('apps/android/features/chat/useNativeChatMediaUpload.ts');
 assert.match(hook,/loadNativePendingVoice\(session.actorId\)/);
 assert.ok(hook.indexOf('await preserveNativePendingVoice')<hook.indexOf('await uploadNativeChatFile(session'));
 assert.match(hook,/void clearNativePendingVoice\(session.actorId,id\)/);
});
