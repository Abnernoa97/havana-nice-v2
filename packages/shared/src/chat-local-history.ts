// Disposable, bounded confirmed-history cache. Never owns transport or outbox.
import type {ChatMessage,ChatReaction,ChatReadReceipt,ChatSession} from './index';
export const CHAT_LOCAL_HISTORY_LIMIT=120;
const MAX_CHARS=250_000;
const MAX_AGE=7*24*60*60*1000;
type HistoryPolicy={limit:number;maxChars:number};
const DEFAULT_HISTORY_POLICY:HistoryPolicy={limit:CHAT_LOCAL_HISTORY_LIMIT,maxChars:MAX_CHARS};
// Android SQLite only: larger recent history, same schema, age and privacy.
// PWA keeps the original limits and its existing encrypted adapter.
export const NATIVE_CHAT_HISTORY_POLICY:HistoryPolicy=Object.freeze({limit:300,maxChars:500_000});
export type LocalChatHistory={
 version:1;actorId:string;savedAt:number;
 messages:ChatMessage[];reactions:ChatReaction[];receipts:ChatReadReceipt[];
};
const confirmed=(m:ChatMessage)=>!!m&&Number.isSafeInteger(m.seq)&&m.seq>0&&!m.pending&&!m.failed&&!m.deletedAt&&
 typeof m.clientMessageId==='string'&&typeof m.senderId==='string'&&typeof m.senderName==='string'&&
 typeof m.text==='string'&&typeof m.sentAt==='string'&&(!m.media||(
 typeof m.media.assetId==='string'&&['photo','video','audio'].includes(m.media.kind)&&
 typeof m.media.mimeType==='string'&&Number.isSafeInteger(m.media.sizeBytes)&&m.media.sizeBytes>0&&typeof m.media.name==='string'));
const validReaction=(r:ChatReaction)=>!!r&&Number.isSafeInteger(r.messageSeq)&&typeof r.actorId==='string'&&['❤️','😂','👍'].includes(r.emoji);
const validReceipt=(r:ChatReadReceipt)=>!!r&&Number.isSafeInteger(r.seq)&&r.seq>=0&&typeof r.actorId==='string'&&typeof r.displayName==='string';
export function captureLocalChatHistory(session:ChatSession,messages:readonly ChatMessage[],reactions:readonly ChatReaction[],receipts:readonly ChatReadReceipt[],now=Date.now(),policy=DEFAULT_HISTORY_POLICY):LocalChatHistory{
 const recent:ChatMessage[]=[];let chars=0;
 for(let i=messages.length-1;i>=0&&recent.length<policy.limit;i--){
  const m=messages[i]!;
  if(!confirmed(m))continue;
  const media=m.media?{assetId:m.media.assetId,kind:m.media.kind,mimeType:m.media.mimeType,sizeBytes:m.media.sizeBytes,name:m.media.name}:null;
  const row:ChatMessage={seq:m.seq,clientMessageId:m.clientMessageId,senderId:m.senderId,senderName:m.senderName,text:m.text,sentAt:m.sentAt,media,replyToSeq:m.replyToSeq??null,editedAt:m.editedAt??null};
  chars+=JSON.stringify(row).length;
  if(chars>policy.maxChars/2)break;
  recent.push(row);
 }
 recent.reverse();
 const seqs=new Set(recent.map(m=>m.seq));
 const result:LocalChatHistory={version:1,actorId:session.actorId,savedAt:now,messages:recent,
  reactions:reactions.filter(r=>validReaction(r)&&seqs.has(r.messageSeq)).slice(-1000).map(r=>({messageSeq:r.messageSeq,actorId:r.actorId,emoji:r.emoji})),
  receipts:receipts.filter(validReceipt).slice(-100).map(r=>({seq:r.seq,actorId:r.actorId,displayName:r.displayName}))};
 if(JSON.stringify(result).length>policy.maxChars)return {...result,reactions:[],receipts:[]};
 return result;
}
export function restoreLocalChatHistory(value:unknown,session:ChatSession,now=Date.now(),policy=DEFAULT_HISTORY_POLICY):LocalChatHistory|null{
 try{
  if(!value||typeof value!=='object')return null;
  const row=value as LocalChatHistory;
  if(row.version!==1||row.actorId!==session.actorId||!Number.isFinite(row.savedAt)||
     row.savedAt>now||now-row.savedAt>MAX_AGE||!(Date.parse(session.expiresAt)>now)||
     !Array.isArray(row.messages)||!Array.isArray(row.reactions)||!Array.isArray(row.receipts)||
     row.messages.length>policy.limit||row.reactions.length>1000||row.receipts.length>100||
     JSON.stringify(row).length>policy.maxChars)return null;
  if(!row.messages.every(confirmed)||!row.reactions.every(validReaction)||!row.receipts.every(validReceipt))return null;
  return captureLocalChatHistory(session,row.messages,row.reactions,row.receipts,row.savedAt,policy);
 }catch{return null;}
}
// The first live snapshot replaces untouched cached objects. Keep real socket
// arrivals, updates and pending rows in the original reconciliation pipeline.
export function withoutRestoredChatRows(before:ChatMessage[],restored:ReadonlySet<ChatMessage>):ChatMessage[]{
 return restored.size?before.filter(m=>!restored.has(m)):before;
}
export async function boundedLocalHistoryRead<T>(work:Promise<T|null>,ms=150):Promise<T|null>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([work.catch(()=>null),new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]);}
 finally{if(timer!==undefined)clearTimeout(timer);}
}

// History writes are independent of the pending-message queue. Capture happens
// after the existing debounce, and the owner is checked again at the actual
// write boundary (a session may change while waiting for the previous write).
export const CHAT_HISTORY_SAVE_DELAY_MS=650;
export function prepareChatHistoryWrite(
 owner:ChatSession,messages:readonly ChatMessage[],reactions:readonly ChatReaction[],receipts:readonly ChatReadReceipt[],
 isCurrent:()=>boolean,write:(value:LocalChatHistory)=>Promise<void>,policy=DEFAULT_HISTORY_POLICY,
):(()=>Promise<void>)|null{
 if(!isCurrent())return null;
 const value=captureLocalChatHistory(owner,messages,reactions,receipts,Date.now(),policy);
 return async()=>{if(isCurrent())await write(value);};
}
