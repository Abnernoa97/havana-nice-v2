// Single outgoing edit/delete policy. Controllers retain ownership of socket, draft and timer refs.
import type {ChatMessage} from './index';
import {isWithinChatEditWindow} from './chat-menu.ts';
export const CHAT_EDIT_ACK_TIMEOUT_MS=10_000;
export type ChatEditDecision='pending'|'empty'|'unchanged'|'expired'|'ready';
export function checkChatEditDecision(
 editing:Pick<ChatMessage,'text'|'sentAt'>,text:string,pending:boolean,now=Date.now(),
):ChatEditDecision{
 if(pending)return 'pending';
 if(!text)return 'empty';
 if(text===editing.text)return 'unchanged';
 if(!isWithinChatEditWindow(editing.sentAt,now))return 'expired';
 return 'ready';
}
export function chatEditPayload(seq:number,text:string):string{
 return JSON.stringify({type:'chat.edit',seq,text});
}
export function chatDeletePayload(seq:number):string{
 return JSON.stringify({type:'chat.delete',seq});
}

// The two clients used the same submission sequence. Keep the existing
// refs, callbacks and timeout; this helper creates no socket or second owner.
type EditSubmission={
 decision:ChatEditDecision;editing:Pick<ChatMessage,'seq'>;text:string;connection:string;openState:number;
 getSocket:()=>{readyState:number;send:(data:string)=>void}|null;
 editPending:{current:{seq:number;text:string}|null};
 editTimeout:{current:ReturnType<typeof setTimeout>|null};
 setSavingEdit:(value:boolean)=>void;setError:(value:string)=>void;
 finishEditing:()=>void;resetEditTimeout:()=>void;abandonPendingEdit:(reason:string)=>void;
};
export function submitChatEdit(options:EditSubmission):void{
 const {decision,editing,text,connection,openState,getSocket,editPending,editTimeout,
  setSavingEdit,setError,finishEditing,resetEditTimeout,abandonPendingEdit}=options;
 if(decision==='pending')return;
 if(decision==='empty'){setError('El mensaje editado no puede quedar vacío.');return;}
 if(decision==='unchanged'){finishEditing();return;}
 if(decision==='expired'){
  setError('El plazo de edición de 15 minutos terminó. El texto sigue aquí para copiarlo.');
  return;
 }
 const ws=getSocket();
 if(connection!=='en vivo'||ws?.readyState!==openState){
  setError('Sin conexión. No se perdió el texto editado; reintenta cuando vuelva Internet.');
  return;
 }
 editPending.current={seq:editing.seq,text};
 setSavingEdit(true);
 try{
  ws.send(chatEditPayload(editing.seq,text));
  resetEditTimeout();
  editTimeout.current=setTimeout(()=>{
   abandonPendingEdit('No se confirmó la edición. Comprueba el mensaje y reintenta.');
  },CHAT_EDIT_ACK_TIMEOUT_MS);
  setError('');
 }catch{
  abandonPendingEdit('Error de conexión. El texto editado sigue disponible.');
 }
}
