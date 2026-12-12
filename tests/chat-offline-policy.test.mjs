import {readPwaSource} from './helpers/pwa-source.mjs';
import {readNativeSource} from './helpers/native-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {captureChatOfflineSnapshot,restoreChatOfflineOutbox,enqueueChatStorageWrite,CHAT_DRAFT_SAVE_DELAY_MS} from '../packages/shared/src/chat-offline.ts';

const session={token:'private-token',actorId:'member:fer',displayName:'Fer',expiresAt:'2100-01-01T00:00:00.000Z'};
const message=(id,deliveryStatus='sending')=>({
 seq:-1,clientMessageId:id,senderId:'member:fer',senderName:'Fer',
 text:'Hola',sentAt:'2026-11-07T14:00:00.000Z',pending:true,failed:false,deliveryStatus,
});

test('one offline snapshot preserves session, draft and interrupted edit without new IDs',()=>{
 const queued=message('m_original','sending');
 const editing={...queued,seq:42,pending:false,text:'Texto antes de editar'};
 const beforeEdit={draft:'Borrador original',replyTo:editing};
 const snapshot=captureChatOfflineSnapshot(session,[queued],'Nuevo texto',editing,beforeEdit);
 assert.equal(snapshot.session,session);
 assert.equal(snapshot.draft,'Nuevo texto');
 assert.equal(snapshot.editing,editing);
 assert.equal(snapshot.beforeEdit,beforeEdit);
 assert.deepEqual(snapshot.outbox.map(x=>x.clientMessageId),['m_original']);
 assert.equal(snapshot.outbox[0].deliveryStatus,'queued');
 assert.equal(snapshot.outbox[0].pending,true);
 assert.equal(queued.deliveryStatus,'sending','never mutate caller or active outbox');
 assert.equal(captureChatOfflineSnapshot(null,[queued],'secret',editing,beforeEdit),null);
});

test('restored outbox requeues all interrupted messages in creation order',()=>{
 const rows=[message('first','error'),message('second','sending')];
 const restored=restoreChatOfflineOutbox(rows);
 assert.deepEqual([...restored.keys()],['first','second']);
 assert.equal(restored.get('first').deliveryStatus,'queued');
 assert.equal(restored.get('second').deliveryStatus,'queued');
 assert.equal(restored.get('first').pending,true);
 assert.equal(rows[0].deliveryStatus,'error','do not rewrite loaded snapshot');
 assert.deepEqual([...restoreChatOfflineOutbox([]).keys()],[]);
});

test('compatibility: no new IndexedDB or Android SQLite storage keys are introduced',()=>{
 const pwa=readFileSync(new URL('../apps/pwa/src/services/local.ts',import.meta.url),'utf8');
 const android=readFileSync(new URL('../apps/android/storage/chatStorage.ts',import.meta.url),'utf8');
 assert.match(pwa,/const KEY = 'offline-outbox-v1'/);
 assert.match(android,/const KEY = 'havana-v2-chat-local-v1'/);
 assert.match(pwa,/indexedDB\.open\(DB, 1\)/);
 assert.match(android,/from '\.\/privateStorage'/);
 assert.match(readFileSync(new URL('../apps/android/storage/privateStorage.ts',import.meta.url),'utf8'),/expo-sqlite\/kv-store/);
 const helper=readFileSync(new URL('../packages/shared/src/chat-offline.ts',import.meta.url),'utf8');
 assert.doesNotMatch(helper,/indexedDB|Storage\.setItem|saveLocalChat|AsyncStorage|WebSocket/);
});

test('one snapshot and restore policy is consumed by both V2 client controllers',()=>{
 for(const path of ['apps/pwa/src/app/App.tsx','apps/android/app/NativeApp.tsx']){
  const code=path==='apps/android/app/NativeApp.tsx'?readNativeSource(import.meta.url):path==='apps/pwa/src/app/App.tsx'?readPwaSource(import.meta.url):readFileSync(new URL('../'+path,import.meta.url),'utf8');
  assert.match(code,/captureChatOfflineSnapshot\(/,path);
  assert.match(code,/restoreChatOfflineOutbox\(saved\.outbox/,path);
  assert.match(code,/editingSnapshot\.current,beforeEdit\.current/,path);
  assert.doesNotMatch(code,/new Map\(saved\.outbox/,path);
  assert.doesNotMatch(code,/outbox: \[\.\.\.outbox\.current\.values\(\)\]\.map/,path);
 }
 const index=readFileSync(new URL('../packages/shared/src/index.ts',import.meta.url),'utf8');
 assert.match(index,/export \{captureChatOfflineSnapshot,restoreChatOfflineOutbox\} from '\.\/chat-offline'/);
});

import {captureLocalChatHistory,restoreLocalChatHistory,withoutRestoredChatRows,boundedLocalHistoryRead,CHAT_LOCAL_HISTORY_LIMIT,NATIVE_CHAT_HISTORY_POLICY,prepareChatHistoryWrite,CHAT_HISTORY_SAVE_DELAY_MS} from '../packages/shared/src/chat-local-history.ts';
test('Local history is bounded, confirmed-only, scoped and contains no signed URLs or local files',()=>{
 const rows=Array.from({length:140},(_,i)=>({...message('m'+(i+1)),seq:i+1,pending:false,failed:false}));
 rows.push({...rows[0],seq:141,deletedAt:'deleted'},{...rows[1],seq:142,pending:true});
 rows[139].media={assetId:'photo',kind:'photo',mimeType:'image/jpeg',sizeBytes:4096,name:'a.jpg',grantUrl:'https://private.invalid',localUri:'file:///private'};
 const snap=captureLocalChatHistory(session,rows,[{messageSeq:140,actorId:'a',emoji:'❤️'},{messageSeq:1,actorId:'b',emoji:'👍'}],[],1000);
 assert.equal(snap.messages.length,CHAT_LOCAL_HISTORY_LIMIT);
 assert.equal(snap.messages[0].seq,21);assert.equal(snap.messages.at(-1).seq,140);
 assert.equal(snap.reactions.length,1);assert.doesNotMatch(JSON.stringify(snap),/private\.invalid|file:\/\/\/|grantUrl/);
 assert.deepEqual(restoreLocalChatHistory(snap,session,1001),snap);
 assert.equal(restoreLocalChatHistory(snap,{...session,actorId:'member:other'},1001),null);
 assert.equal(restoreLocalChatHistory(snap,session,1000+8*86400000),null);
 assert.equal(restoreLocalChatHistory({...snap,messages:[null]},session,1001),null);
 assert.equal(restoreLocalChatHistory({...snap,messages:[{...rows[0],pending:true}]},session,1001),null);
});
test('First live server snapshot discards untouched old cache while retaining live arrivals and pending sends',()=>{
 const old={...message('old'),seq:4,pending:false},deleted={...message('deleted'),seq:5,pending:false};
 const updated={...old,text:'Live edit'},incoming={...message('new'),seq:8,pending:false},pending=message('outbox');
 const baseline=new Set([old,deleted]);
 assert.deepEqual(withoutRestoredChatRows([updated,deleted,incoming,pending],baseline),[updated,incoming,pending]);
 assert.deepEqual(withoutRestoredChatRows([old,deleted],baseline),[]);
 const live=[incoming,pending];assert.equal(withoutRestoredChatRows(live,new Set()),live);
});
test('Slow or broken cache cannot block normal access',async()=>{
 assert.equal(await boundedLocalHistoryRead(Promise.resolve('ready')), 'ready');
 assert.equal(await boundedLocalHistoryRead(Promise.reject(Error('storage'))),null);
 assert.equal(await boundedLocalHistoryRead(new Promise(()=>{}),5),null);
});
test('History persistence is independent of existing outbox and transport',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const pwa=read('apps/pwa/src/services/local.ts'),native=read('apps/android/storage/chatStorage.ts');
 assert.match(pwa,/HISTORY_KEY='confirmed-history-v1'/);
 assert.match(native,/HISTORY_KEY='havana-v2-chat-confirmed-history-v1'/);
 assert.match(pwa,/crypto\.subtle\.encrypt/);assert.match(pwa,/crypto\.subtle\.decrypt/);
 for(const file of ['apps/android/features/chat/useNativeChatController.ts','apps/pwa/src/features/chat/usePwaChatController.ts']){
  const owner=read(file);
  assert.match(owner,/const cachedHistory=boundedLocalHistoryRead/);
  assert.match(owner,/approved\.token===saved\.session\.token\?restoreLocalChatHistory/);
  assert.match(owner,/withoutRestoredChatRows\(before,restored\)/);
  assert.match(owner,/\[session\?\.token,messages,reactions,receipts\]/);
  assert.match(owner,/function revokeCurrentAccess\(\) \{\s*clearLocalHistory\(\)/);
  assert.match(owner,/historyReady\.current=true/);
  assert.match(owner,/captureChatOfflineSnapshot\(/);
 }
});

test('O2.1 persistence queues preserve write order and recover after failures',async()=>{
 const order=[];let release;
 const first=enqueueChatStorageWrite(Promise.resolve(),async()=>{order.push('start');await new Promise(resolve=>{release=resolve;});order.push('finish');throw Error('disk');});
 const second=enqueueChatStorageWrite(first,()=>{order.push('next');});
 await Promise.resolve();await Promise.resolve();assert.deepEqual(order,['start']);
 release();await second;assert.deepEqual(order,['start','finish','next']);
 assert.equal(CHAT_DRAFT_SAVE_DELAY_MS,350);
 assert.equal(CHAT_HISTORY_SAVE_DELAY_MS,650);
});
test('O2.1 history snapshot captures only current owner and rechecks before actual write',async()=>{
 let current=true;const writes=[];
 const row={...message('confirmed'),seq:11,pending:false,failed:false};
 const args=[session,[row],[],[],()=>current,async value=>{writes.push(value);}];
 const write=prepareChatHistoryWrite(...args);
 assert.ok(write);row.text='changed after capture';
 await write();assert.equal(writes[0].messages[0].text,'Hola');
 const queued=prepareChatHistoryWrite(...args);assert.ok(queued);
 current=false;await queued();assert.equal(writes.length,1);
 assert.equal(prepareChatHistoryWrite(...args),null);
});
test('O2.1 both original persistence adapters use shared scheduling without changing storage keys or owners',()=>{
 for(const file of ['apps/android/features/chat/useNativeChatController.ts','apps/pwa/src/features/chat/usePwaChatController.ts']){
  const code=readFileSync(new URL('../'+file,import.meta.url),'utf8');
  assert.match(code,/enqueueChatStorageWrite\(storageQueue.current/);
  assert.match(code,/enqueueChatStorageWrite\(historyStorageQueue.current/);
  assert.match(code,/prepareChatHistoryWrite\(owner,messages,reactions,receipts/);
  assert.match(code,/\},CHAT_DRAFT_SAVE_DELAY_MS\)/);
  assert.match(code,/\},CHAT_HISTORY_SAVE_DELAY_MS\)/);
 }
});

test('ABC: Android reads 300 recent confirmed rows without altering iPhone history or its existing key',()=>{
 const rows=Array.from({length:350},(_,i)=>({...message('n'+i),seq:i+1,pending:false,failed:false}));
 const native=captureLocalChatHistory(session,rows,[],[],1000,NATIVE_CHAT_HISTORY_POLICY);
 const web=captureLocalChatHistory(session,rows,[],[],1000);
 assert.equal(native.messages.length,300);assert.equal(native.messages[0].seq,51);
 assert.equal(web.messages.length,120);
 assert.deepEqual(restoreLocalChatHistory(native,session,1001,NATIVE_CHAT_HISTORY_POLICY),native);
 assert.deepEqual(restoreLocalChatHistory(web,session,1001,NATIVE_CHAT_HISTORY_POLICY),web);
 assert.equal(restoreLocalChatHistory(native,{...session,actorId:'other'},1001,NATIVE_CHAT_HISTORY_POLICY),null);
 assert.equal(restoreLocalChatHistory(native,session,1000+8*86400000,NATIVE_CHAT_HISTORY_POLICY),null);
});

test('G: vault migration verifies before replacing the same SQLite key; failures retain original and revoke is serialized',async()=>{
 const source=readFileSync(new URL('../apps/android/storage/privateStorage.ts',import.meta.url),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const key='havana-v2-chat-local-v1',original=JSON.stringify({session,outbox:[message('preserve')],draft:'keep'}),rows=new Map([[key,original]]),writes=[];
 let fail=false;
 const vault={seal:async(k,v)=>{if(fail)throw Error('key unavailable');return Buffer.from(k+'\\n'+v).toString('base64');},
 open:async(k,v)=>{const clear=Buffer.from(v,'base64').toString();if(!clear.startsWith(k+'\\n'))throw Error('wrong record');return clear.slice(k.length+1);}};
 const storage={getItem:async k=>rows.get(k)??null,setItem:async(k,v)=>{writes.push('write');rows.set(k,v);},removeItem:async k=>{writes.push('remove');rows.delete(k);}};
 const exports={};runInNewContext(code,{exports,Map,Promise,Error,require:n=>n==='expo'?{requireOptionalNativeModule:()=>vault}:{__esModule:true,default:storage}});
 fail=true;await assert.rejects(exports.readPrivateNativeRecord(key));assert.equal(rows.get(key),original);assert.equal(writes.length,0);
 fail=false;assert.equal(await exports.readPrivateNativeRecord(key),original);assert.match(rows.get(key),/^HNKS1:/);assert.doesNotMatch(rows.get(key),/private-token/);
 assert.equal(await exports.readPrivateNativeRecord(key),original);assert.equal(writes.length,1);
 const w=exports.writePrivateNativeRecord(key,original),clear=exports.writePrivateNativeRecord(key,null);await Promise.all([w,clear]);
 assert.equal(rows.has(key),false);assert.equal(writes.at(-1),'remove');
 const native=readFileSync(new URL('../apps/android/modules/havana-private-storage/android/src/main/java/expo/modules/havanaprivate/HavanaPrivateStorageModule.kt',import.meta.url),'utf8');
 assert.match(native,/AndroidKeyStore/);assert.match(native,/AES\/GCM\/NoPadding/);assert.match(native,/cipher\.updateAAD\(record.toByteArray/);
 assert.match(native,/setRandomizedEncryptionRequired\(true\)/);
 assert.equal(JSON.parse(readFileSync(new URL('../apps/android/app.json',import.meta.url),'utf8')).expo.android.allowBackup,false);
});
