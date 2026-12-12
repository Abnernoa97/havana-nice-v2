import {readPrivateNativeRecord,writePrivateNativeRecord} from './privateStorage';
import {type ChatMessage,type ChatSession,type LocalChatHistory} from '@havana/shared';

// Private app sandbox in the isolated V2 Android package.
// Persist the currently authorized named Chat session and offline state.
// The server (D1) verifies the token on restoration; local storage alone never grants access.
export interface NativeLocalChat {
  session: ChatSession;
  outbox: ChatMessage[];
  draft?: string;
  // Preserve the target of an interrupted edit, not just the edited text.
  editing?: ChatMessage | null;
  beforeEdit?: { draft:string; replyTo:ChatMessage|null } | null;
}
// Persistent storage identifier shared with installed Android 0.0.10. Do not
// rename for cleanup: it would orphan the existing session, drafts and outbox.
const KEY = 'havana-v2-chat-local-v1';

export async function loadNativeLocalChat(): Promise<NativeLocalChat | null> {
  const raw = await readPrivateNativeRecord(KEY);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as NativeLocalChat;
    if (!data?.session?.token || !Array.isArray(data.outbox)) return null;
    return data;
  } catch { return null; }
}
export async function saveNativeLocalChat(value: NativeLocalChat | null): Promise<void> {
  if (!value) await writePrivateNativeRecord(KEY,null);
  else await writePrivateNativeRecord(KEY, JSON.stringify(value));
}


// Separate disposable key; never rewrite the outgoing queue for a history update.
const HISTORY_KEY='havana-v2-chat-confirmed-history-v1';
export async function loadNativeChatHistory():Promise<unknown>{
 try{const raw=await readPrivateNativeRecord(HISTORY_KEY);return raw?JSON.parse(raw):null;}catch{return null;}
}
export async function saveNativeChatHistory(value:LocalChatHistory|null):Promise<void>{
 try{
  if(value)await writePrivateNativeRecord(HISTORY_KEY,JSON.stringify(value));
  else await writePrivateNativeRecord(HISTORY_KEY,null);
 }catch{/* A cache failure never blocks sending or session persistence. */}
}
