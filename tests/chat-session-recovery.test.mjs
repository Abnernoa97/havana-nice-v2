import {readPwaSource} from './helpers/pwa-source.mjs';
import {readNativeSource} from './helpers/native-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recoverChatAccess,resumeChatConnection} from '../packages/shared/src/chat-session-recovery.ts';

const saved={token:'existing-private-token',actorId:'member:fer',displayName:'Fer',expiresAt:'2100-01-01T00:00:00Z'};
const read=path=>path==='apps/android/app/NativeApp.tsx'?
  readNativeSource(import.meta.url):path==='apps/pwa/src/app/App.tsx'?readPwaSource(import.meta.url):readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('validated session uses server identity and never replaces token with old local credentials',async()=>{
 const updated={...saved,token:'server-revalidated-token'};
 assert.deepEqual(await recoverChatAccess(saved,async incoming=>{
  assert.equal(incoming,saved);return updated;
 }),{state:'authorized',session:updated});
});

test('confirmed revocation discards the session instead of returning the offline fallback',async()=>{
 assert.deepEqual(await recoverChatAccess(saved,async()=>null),{state:'revoked',session:null});
});

test('network failure keeps the existing offline session for later retry, no extra login',async()=>{
 let calls=0;
 const result=await recoverChatAccess(saved,async()=>{calls++;throw Error('offline');});
 assert.equal(calls,1);
 assert.deepEqual(result,{state:'offline',session:saved});
});

test('PWA and native use one restoration decision while retaining their own socket transports',()=>{
 const web=read('apps/pwa/src/app/App.tsx');
 const native=read('apps/android/app/NativeApp.tsx');
 const platformSocket=read('apps/android/services/native-chat-socket.ts');
 const shared=read('packages/shared/src/index.ts');
 for(const src of [web,native]){
  assert.match(src,/chatSessionExpired\(saved\.session\)/);
  assert.match(src,src===web?/recoverChatAccess\(saved\.session,restoreNamedChatSession\)/:/recoverChatAccess\(saved\.session,value=>runNativeTransferStep/);
  assert.match(src,/access\.state==='revoked'/);
  assert.match(src,/const approved=access\.session/);
  assert.match(src,/restoreChatOfflineOutbox\(saved\.outbox/);
  assert.match(src,/captureChatOfflineSnapshot\(/);
 }
 assert.match(shared,/export \{recoverChatAccess\} from '\.\/chat-session-recovery'/);
 // The constructor is guarded against synchronous transport errors.
 assert.match(web,/try\s*\{\s*ws\s*=\s*openChatSocket\(next\);\s*\}\s*catch\s*\{/);
 assert.match(native,/try\s*\{\s*ws\s*=\s*openNativeChatSocket\(next\);\s*\}\s*catch\s*\{/);
 for(const src of [web,native]){
  assert.match(src,/socket\.current\s*=\s*ws;/);
  assert.match(src,/connectionTimers\.current\.watchHandshake\(/);
  assert.match(src,/setConnection\('sin conexión'\)/);
 }
 assert.match(platformSocket,/Authorization:`Bearer \$\{session\.token\}`/);
 assert.match(platformSocket,/\['havana-v2'\]/);
 assert.doesNotMatch(platformSocket,/setTimeout|retry|\.onmessage|localStorage|sessionStorage|AsyncStorage/);
 assert.doesNotMatch(native,/new NativeWebSocket\(/);
});

test('Android launch retains recovery validation, removes unused health fetch and defers only initial connection',()=>{
 const native=readFileSync(new URL('../apps/android/features/chat/useNativeChatController.ts',import.meta.url),'utf8');
 assert.doesNotMatch(native,/fetchBackendHealth|setApiState/);
 assert.match(native,/const access=await recoverChatAccess\(saved\.session,value=>runNativeTransferStep/);
 assert.match(native,/if \(access\.state==='revoked'\)/);
 assert.match(native,/startupConnect\.current=approved/);
 assert.match(native,/if\(restoringAccess\|\|!approved\|\|session\?\.token!==approved\.token\)return/);
 assert.match(native,/const frame=requestAnimationFrame/);
 assert.match(native,/startupConnect\.current!==approved\|\|activeSession\.current\?\.token!==approved\.token/);
 assert.match(native,/if\(appLifecycle\.current==='active'&&!socket\.current\)connectLatest\.current\(approved\)/);
 assert.match(native,/return\(\)=>cancelAnimationFrame\(frame\)/);
 assert.match(native,/function connect\(next: ChatSession\)[\s\S]{0,130}startupConnect\.current=null/);
 assert.match(native,/restoreNamedChatSession\(currentSession,undefined,signal\),validation.signal/);
 assert.match(native,/restoreNamedChatSession\(value,undefined,signal\),request.signal/);
 assert.match(native,/resumeValidation.current\?\.abort\(\)/);
 assert.match(native,/startupValidation.current\?\.abort\(\)/);
 assert.match(native,/if \(state === 'active' && currentSession\) \{[\s\S]{0,150}startupConnect\.current=null;/);
 assert.match(native,/console\.info\('\[HAVANA startup\]',\{storageMs,validationMs,totalMs:Date\.now\(\)-started,outcome\}\)/);
});

test('O2.4 foreground resume uses fresh authorization, refreshes open socket and preserves offline session',async()=>{
 const fresh={...saved,token:'fresh-token'},events=[];
 let current=true,open=false;
 const callbacks={validResponse:()=>current,hasOpenSocket:()=>open,
  reconnect:session=>events.push(['connect',session]),refresh:()=>events.push(['refresh']),revoke:()=>events.push(['revoke'])};
 await resumeChatConnection(saved,Promise.resolve(fresh),callbacks);
 assert.deepEqual(events,[['connect',fresh]]);
 open=true;events.length=0;
 await resumeChatConnection(saved,Promise.resolve(fresh),callbacks);
 assert.deepEqual(events,[['refresh']]);
 events.length=0;
 await resumeChatConnection(saved,Promise.resolve(null),callbacks);
 assert.deepEqual(events,[['revoke']]);
 events.length=0;
 await resumeChatConnection(saved,Promise.reject(Error('offline')),callbacks);
 assert.deepEqual(events,[['connect',saved]]);
 current=false;events.length=0;
 await resumeChatConnection(saved,Promise.resolve(fresh),callbacks);
 await resumeChatConnection(saved,Promise.resolve(null),callbacks);
 await resumeChatConnection(saved,Promise.reject(Error('offline')),callbacks);
 assert.deepEqual(events,[]);
});
test('O2.4 a late validation cannot resurrect a previous member',async()=>{
 let resolve,current=true;const calls=[];
 const work=new Promise(r=>{resolve=r;});
 const result=resumeChatConnection(saved,work,{validResponse:()=>current,hasOpenSocket:()=>false,
  reconnect:()=>calls.push('connect'),refresh:()=>calls.push('refresh'),revoke:()=>calls.push('revoke')});
 current=false;resolve(saved);await result;assert.deepEqual(calls,[]);
});
