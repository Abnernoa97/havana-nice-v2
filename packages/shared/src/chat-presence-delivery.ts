// Shared delivery: each platform retains its sole socket, lifecycle and refs.
import type {ChatEmoji} from './index';
import {chatReadReceiptPayload,chatReactionPayload,chatTypingPayload} from './chat-presence.ts';
type PresenceSocket={readyState:number;send:(data:string)=>void};
type Cell<T>={current:T};
export type ChatReadWatermark<S>={socket:S;seq:number};
export const CHAT_TYPING_VISIBLE_MS={android:4300,pwa:4200} as const;
// Called only after the controller verifies the visible screen and session.
export function sendVisibleChatRead<S extends PresenceSocket>(
 ws:S|null,seq:number,openState:number,last:Cell<ChatReadWatermark<S>|null>,
):void{
 if(!ws||ws.readyState!==openState)return;
 if(last.current?.socket===ws&&last.current.seq>=seq)return;
 const payload=chatReadReceiptPayload(seq);
 if(!payload)return;
 try{ws.send(payload);last.current={socket:ws,seq};}
 catch{/* Retry on next visible event or reconnect. */}
}
export function sendChatReaction(ws:PresenceSocket|null,seq:number,emoji:ChatEmoji,openState:number):void{
 const payload=chatReactionPayload(seq,emoji);
 if(payload&&ws?.readyState===openState)ws.send(payload);
}
export function sendChatTyping(ws:PresenceSocket|null,value:string,now:number,openState:number,last:Cell<number>):void{
 if(ws?.readyState!==openState)return;
 const payload=chatTypingPayload(value,now,last.current);
 if(payload){last.current=now;ws.send(payload);}
}
export function showChatTyping(label:string,active:boolean,setTyping:(value:string)=>void,
 timer:Cell<ReturnType<typeof setTimeout>|null>,duration:number):void{
 setTyping(label);
 if(timer.current)clearTimeout(timer.current);
 if(active)timer.current=setTimeout(()=>setTyping(''),duration);
}
