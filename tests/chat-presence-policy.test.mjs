import {readPwaSource} from './helpers/pwa-source.mjs';
import {readNativeSource} from './helpers/native-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chatReactionPayload,chatTypingPayload,chatReadReceiptPayload,CHAT_TYPING_THROTTLE_MS}
 from '../packages/shared/src/chat-presence.ts';
import {sendVisibleChatRead,sendChatReaction,sendChatTyping,showChatTyping,CHAT_TYPING_VISIBLE_MS} from '../packages/shared/src/chat-presence-delivery.ts';

test('reaction retains server message shape and ignores unconfirmed seq',()=>{
 assert.equal(chatReactionPayload(0,'❤️'),null);
 assert.equal(chatReactionPayload(-1,'😂'),null);
 assert.deepEqual(JSON.parse(chatReactionPayload(3,'👍')),{type:'chat.react',messageSeq:3,emoji:'👍'});
});
test('read receipts retain the same event and never send pending sequence',()=>{
 assert.equal(chatReadReceiptPayload(0),null);
 assert.equal(chatReadReceiptPayload(-3),null);
 assert.deepEqual(JSON.parse(chatReadReceiptPayload(42)),{type:'chat.read',seq:42});
});
test('typing retains 1700ms edge and trimmed inactive draft',()=>{
 assert.equal(CHAT_TYPING_THROTTLE_MS,1700);
 assert.equal(chatTypingPayload('hola',1700,0),null);
 assert.deepEqual(JSON.parse(chatTypingPayload('hola',1701,0)),{type:'chat.typing',active:true});
 assert.deepEqual(JSON.parse(chatTypingPayload('   ',3702,1701)),{type:'chat.typing',active:false});
});
test('one pure policy, while each platform retains its WebSocket owner',()=>{
 const shared=readFileSync(new URL('../packages/shared/src/chat-presence.ts',import.meta.url),'utf8');
 assert.doesNotMatch(shared,/new WebSocket|\.send\(|localStorage|AsyncStorage|setTimeout|useEffect/);
 for(const p of ['apps/pwa/src/app/App.tsx','apps/android/app/NativeApp.tsx']){
  const src=p==='apps/android/app/NativeApp.tsx'?readNativeSource(import.meta.url):readPwaSource(import.meta.url);
  assert.match(src,/sendChatReaction\(socket.current,seq,emoji,WebSocket.OPEN\)/,p);
  assert.match(src,/sendVisibleChatRead\(ws,seq,WebSocket.OPEN,lastReadSent\)/,p);
  assert.match(src,/activeScreen!=='chat'\|\|readScreen.current!=='chat'\|\|!session\|\|activeSession.current\?\.token!==session.token/,p);
  assert.match(src,p.includes('android')?/appLifecycle.current!=='active'/ : /document.visibilityState!=='visible'/,p);
  assert.doesNotMatch(src,/JSON\.stringify\(\{type:'chat\.read'/,p);
  assert.match(src,/sendChatTyping\(socket.current,value,now,WebSocket.OPEN,typingLast\)/,p);
  assert.match(src,/showChatTyping\(label,active,setTyping,typingTimer,CHAT_TYPING_VISIBLE_MS\./,p);
  assert.doesNotMatch(src,/JSON\.stringify\(\{type:'chat\.typing'/,p);
  assert.doesNotMatch(src,/JSON\.stringify\(\{type:'chat\.react'/,p);
 }
});

test('O2.3 read watermark suppresses duplicate/older reads and retries after failure or reconnect',()=>{
 const events=[],last={current:null};
 const a={readyState:1,send:data=>events.push(JSON.parse(data))};
 sendVisibleChatRead(a,5,1,last);sendVisibleChatRead(a,5,1,last);sendVisibleChatRead(a,4,1,last);
 sendVisibleChatRead(a,0,1,last);sendVisibleChatRead(null,6,1,last);
 assert.deepEqual(events,[{type:'chat.read',seq:5}]);
 a.readyState=0;sendVisibleChatRead(a,6,1,last);assert.equal(last.current.seq,5);
 a.readyState=1;
 const failing={readyState:1,send:()=>{throw Error('offline');}};
 sendVisibleChatRead(failing,6,1,last);assert.equal(last.current.socket,a);
 sendVisibleChatRead(a,6,1,last);
 const next={...a};sendVisibleChatRead(next,6,1,last);
 assert.deepEqual(events.map(e=>e.seq),[5,6,6]);assert.equal(last.current.socket,next);
});
test('O2.3 typing and reactions retain event format and throttle boundary',()=>{
 const events=[],last={current:0};
 const ws={readyState:1,send:data=>events.push(JSON.parse(data))};
 sendChatTyping(ws,'Hola',1700,1,last);sendChatTyping(ws,'Hola',1701,1,last);
 sendChatTyping(ws,'',3401,1,last);sendChatTyping(ws,'',3402,1,last);
 sendChatReaction(ws,0,'❤️',1);sendChatReaction(ws,8,'👍',1);
 ws.readyState=0;sendChatTyping(ws,'Hola',6000,1,last);sendChatReaction(ws,8,'❤️',1);
 assert.deepEqual(events,[{type:'chat.typing',active:true},{type:'chat.typing',active:false},{type:'chat.react',messageSeq:8,emoji:'👍'}]);
 assert.equal(last.current,3402);
});
test('O2.3 incoming typing retains platform durations and cancels its timer',()=>{
 assert.deepEqual(CHAT_TYPING_VISIBLE_MS,{android:4300,pwa:4200});
 const labels=[],timer={current:null};
 showChatTyping('Fer',true,v=>labels.push(v),timer,4300);
 assert.ok(timer.current);
 try{showChatTyping('',false,v=>labels.push(v),timer,4300);assert.deepEqual(labels,['Fer','']);}
 finally{if(timer.current)clearTimeout(timer.current);}
});
