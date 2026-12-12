import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkChatEditDecision,chatEditPayload,chatDeletePayload,CHAT_EDIT_ACK_TIMEOUT_MS,submitChatEdit} from '../packages/shared/src/chat-message-mutations.ts';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const now=Date.parse('2026-11-23T20:00:00.000Z');
const editing={seq:101,text:'Original',sentAt:new Date(now-60_000).toISOString()};
test('edit pending, empty and unchanged decisions preserve their order',()=>{
 assert.equal(checkChatEditDecision(editing,'Nuevo',true,now),'pending');
 assert.equal(checkChatEditDecision(editing,'',false,now),'empty');
 assert.equal(checkChatEditDecision(editing,'Original',false,now),'unchanged');
 assert.equal(checkChatEditDecision(editing,'Nuevo',false,now),'ready');
});
test('15-minute cutoff preserves identical boundary behavior',()=>{
 const within={...editing,sentAt:new Date(now-899_999).toISOString()};
 const atLimit={...editing,sentAt:new Date(now-900_000).toISOString()};
 assert.equal(checkChatEditDecision(within,'Actualizado',false,now),'ready');
 assert.equal(checkChatEditDecision(atLimit,'Actualizado',false,now),'expired');
 assert.equal(checkChatEditDecision(atLimit,'Original',false,now),'unchanged');
});
test('wire protocol and confirmation timeout are unchanged',()=>{
 assert.deepEqual(JSON.parse(chatEditPayload(101,'¿Listos?')),{type:'chat.edit',seq:101,text:'¿Listos?'});
 assert.deepEqual(JSON.parse(chatDeletePayload(101)),{type:'chat.delete',seq:101});
 assert.equal(CHAT_EDIT_ACK_TIMEOUT_MS,10000);
});
test('Android/PWA share one policy and never rebuild the outgoing mutation payload',()=>{
 const index=read('packages/shared/src/index.ts'),shared=read('packages/shared/src/chat-message-mutations.ts');
 assert.match(shared,/ws\.send\(chatEditPayload\(editing\.seq,text\)\)/);
 assert.match(shared,/\},CHAT_EDIT_ACK_TIMEOUT_MS\)/);
 for(const path of ['apps/pwa/src/features/chat/usePwaChatController.ts','apps/android/features/chat/useNativeChatController.ts']){
  const src=read(path);
  assert.match(src,/checkChatEditDecision\(editing,text,!!editPending\.current\)/);
  assert.match(src,/submitChatEdit\(\{decision,editing,text,connection,openState:WebSocket.OPEN,/);
  assert.match(src,/getSocket:\(\)=>socket.current,editPending,editTimeout,setSavingEdit,setError/);
  assert.match(src,/ws\.send\(chatDeletePayload\(message\.seq\)\)/);
  assert.doesNotMatch(src,/ws\.send\(chatEditPayload/);
  assert.doesNotMatch(src,/JSON\.stringify\(\{type:'chat\.edit'|JSON\.stringify\(\{type:'chat\.delete'/);
 }
 assert.match(index,/export \{checkChatEditDecision,chatEditPayload,chatDeletePayload,CHAT_EDIT_ACK_TIMEOUT_MS\}/);
});

test('O2.2 edit submission preserves decision order, disconnected draft and server acknowledgement',()=>{
 const calls=[],pending={current:null},timer={current:null};
 const options={decision:'ready',editing,text:'Nuevo',connection:'en vivo',openState:1,
  getSocket:()=>({readyState:1,send:data=>calls.push(['send',JSON.parse(data)])}),
  editPending:pending,editTimeout:timer,setSavingEdit:v=>calls.push(['saving',v]),
  setError:v=>calls.push(['error',v]),finishEditing:()=>calls.push(['finish']),
  resetEditTimeout:()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;calls.push(['reset']);},
  abandonPendingEdit:reason=>{pending.current=null;calls.push(['abandon',reason]);}};
 for(const decision of ['pending','empty','unchanged','expired']){
  calls.length=0;submitChatEdit({...options,decision});
  assert.equal(pending.current,null);assert.equal(timer.current,null);
  assert.equal(calls.length,decision==='pending'?0:1);
  if(decision==='unchanged')assert.deepEqual(calls,[['finish']]);
 }
 calls.length=0;submitChatEdit({...options,connection:'desconectado'});
 assert.match(calls[0][1],/No se perdió el texto/);assert.equal(pending.current,null);
 calls.length=0;
 try{
  submitChatEdit(options);
  assert.deepEqual(pending.current,{seq:101,text:'Nuevo'});
  assert.deepEqual(calls,[['saving',true],['send',{type:'chat.edit',seq:101,text:'Nuevo'}],['reset'],['error','']]);
  assert.ok(timer.current);
 }finally{if(timer.current)clearTimeout(timer.current);timer.current=null;}
 calls.length=0;
 submitChatEdit({...options,getSocket:()=>({readyState:1,send:()=>{throw Error('offline');}})});
 assert.equal(pending.current,null);assert.equal(timer.current,null);
 assert.match(calls[1][1],/texto editado sigue disponible/);
});
