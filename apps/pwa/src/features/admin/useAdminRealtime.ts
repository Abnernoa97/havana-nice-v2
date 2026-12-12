// The single Admin real-time connection. No member mutations, login, or
// persisted credentials; the mounted Admin controller supplies its session.
import {useEffect} from 'react';
import {openAdminRealtime,adminVerify,isAdminUnauthorized,type AdminSession,type AdminChatStreamEvent} from '../../services/admin-api';

type RealtimeState='waiting'|'connected'|'reconnecting';
type Options={
 session:AdminSession|null;
 refreshMembers:(token:string)=>Promise<void>;
 refreshDuplicateAlerts:(token:string)=>Promise<void>;
 setSession:(session:AdminSession|null)=>void;
 setError:(message:string)=>void;
 setRealtime:(state:RealtimeState)=>void;
 setChatEvent:(event:AdminChatStreamEvent|null)=>void;
 onActivity:()=>void;
};
export function useAdminRealtime({session,refreshMembers,refreshDuplicateAlerts,setSession,setError,setRealtime,setChatEvent,onActivity}:Options):void{
 useEffect(()=>{
   if(!session){setRealtime('waiting');return;}
   let active=true,socket:WebSocket|null=null,timer:ReturnType<typeof setTimeout>|null=null;
   let watchdog:ReturnType<typeof setTimeout>|null=null;
   let retry=1000;
   const clearWatchdog=()=>{
     if(watchdog!==null){clearTimeout(watchdog);watchdog=null;}
   };
   const clearRetry=()=>{
     if(timer!==null){clearTimeout(timer);timer=null;}
   };
   const reconnect=()=>{
     if(!active||document.hidden||!navigator.onLine)return;
     // One Admin socket at a time: avoid duplicates when online/foreground fires
     // while a connection is still opening or an old close event is pending.
     if(socket&&(socket.readyState===WebSocket.OPEN||socket.readyState===WebSocket.CONNECTING))return;
     clearRetry();
     setRealtime('reconnecting');
     try{
       const opened=openAdminRealtime(session.token,event=>{
         if(!active||socket!==opened)return;
         if(event.type==='admin.ready'){retry=1000;setRealtime('connected');void refreshMembers(session.token);void refreshDuplicateAlerts(session.token);}
         if(event.type==='admin.invalidate'&&event.topic==='members'){void refreshMembers(session.token);void refreshDuplicateAlerts(session.token);}
         if(event.type==='admin.ready'||event.type==='admin.invalidate'||event.type==='admin.chat.read'||event.type==='admin.chat.message')onActivity();
         if(event.type.startsWith('admin.chat.'))setChatEvent(event as AdminChatStreamEvent);
       });
       socket=opened;
       // Prevent Admin from remaining in CONNECTING forever after an iPhone network switch.
       watchdog=setTimeout(()=>{
         if(!active||socket!==opened||opened.readyState===WebSocket.OPEN)return;
         watchdog=null;socket=null;
         try{opened.close();}catch{}
         setRealtime('reconnecting');
         if(!document.hidden&&navigator.onLine){
           clearRetry();timer=setTimeout(()=>{timer=null;reconnect();},retry);
           retry=Math.min(15000,retry*2);
         }
       },9000);
       opened.onopen=()=>{if(active&&socket===opened)clearWatchdog();};
       opened.onclose=e=>{
         // Ignore a stale socket closed by offline/background transitions.
         if(!active||socket!==opened)return;
         clearWatchdog();socket=null;
         setRealtime('reconnecting');
         if(e.code===4003){setSession(null);setError('Tu sesión administrativa fue revocada.');return;}
         if(!document.hidden&&navigator.onLine){
           clearRetry();
           timer=setTimeout(()=>{timer=null;reconnect();},retry);
           retry=Math.min(15000,retry*2);
         }
       };
       opened.onerror=()=>{if(active&&socket===opened)setRealtime('reconnecting');};
     }catch{
       if(active&&!document.hidden&&navigator.onLine){
         clearRetry();
         timer=setTimeout(()=>{timer=null;reconnect();},retry);
         retry=Math.min(15000,retry*2);
       }
     }
   };
   const resume=()=>{
     if(!active)return;
     if(document.hidden||!navigator.onLine){
       clearRetry();
       const previous=socket;
       clearWatchdog();socket=null; // The next foreground/online event may connect immediately.
       if(previous&&previous.readyState!==WebSocket.CLOSED)previous.close();
       setRealtime('reconnecting');
       return;
     }
     void adminVerify(session.token).then(()=>{void refreshMembers(session.token);void refreshDuplicateAlerts(session.token);}).catch(reason=>{
       if(!active)return;
       if(isAdminUnauthorized(reason)){setSession(null);setError('Tu sesión administrativa expiró.');}
       else setError('Sin conexión temporal. La sesión sigue abierta; se actualizará al reconectar.');
     });
     if(!socket||socket.readyState===WebSocket.CLOSING||socket.readyState===WebSocket.CLOSED){
       socket=null;
       reconnect();
     }
   };
   const duration=Math.max(0,Date.parse(session.expiresAt)-Date.now());
   const expiryTimer=setTimeout(()=>{if(active){setSession(null);setError('La sesión administrativa expiró.');}},duration);
   document.addEventListener('visibilitychange',resume);
   window.addEventListener('online',resume);
   window.addEventListener('offline',resume);
   reconnect();
   return()=>{
     active=false;clearTimeout(expiryTimer);clearWatchdog();if(timer)clearTimeout(timer);
     document.removeEventListener('visibilitychange',resume);
     window.removeEventListener('online',resume);
     window.removeEventListener('offline',resume);
     socket?.close();
   };
 },[session,refreshMembers,refreshDuplicateAlerts,onActivity]);
}
