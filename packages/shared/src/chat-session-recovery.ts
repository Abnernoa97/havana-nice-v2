// A single offline-first session restoration decision for PWA and native.
// Storage, navigation and WebSocket ownership remain with each existing client.
// A confirmed server revocation must never be mistaken for a network outage.
import type {ChatSession} from './index';

export type ChatAccessRecovery =
  | {state:'authorized';session:ChatSession}
  | {state:'offline';session:ChatSession}
  | {state:'revoked';session:null};

export async function recoverChatAccess(
  saved:ChatSession,
  validate:(session:ChatSession)=>Promise<ChatSession|null>,
):Promise<ChatAccessRecovery>{
  try{
    const authorized=await validate(saved);
    return authorized
      ? {state:'authorized',session:authorized}
      : {state:'revoked',session:null};
  }catch{
    // Retain the existing offline draft/outbox and retry verification on resume.
    return {state:'offline',session:saved};
  }
}

// Resume validation consumes the same already-started promise, and checks the
// owner's generation, token and foreground gate on both success and failure.
// Socket, validation transport, navigation and offline storage remain platform-owned.
type ResumeChatConnectionOptions={
 validResponse:()=>boolean;
 hasOpenSocket:()=>boolean;
 reconnect:(session:ChatSession)=>void;
 refresh:()=>void;
 revoke:()=>void;
};
export function resumeChatConnection(
 saved:ChatSession,validation:Promise<ChatSession|null>,options:ResumeChatConnectionOptions,
):Promise<void>{
 const {validResponse,hasOpenSocket,reconnect,refresh,revoke}=options;
 return validation.then(valid=>{
  if(!validResponse())return;
  if(!valid){revoke();return;}
  if(!hasOpenSocket())reconnect(valid);
  else refresh();
 }).catch(()=>{
  // Network failure retains the current local session, not a new login.
  if(validResponse())reconnect(saved);
 });
}
