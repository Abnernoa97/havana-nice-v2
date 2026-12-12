// Session keepalive only: the Admin controller remains the sole session owner.
import {useEffect,type Dispatch,type SetStateAction} from 'react';
import {adminHeartbeat,adminCloseOnExit,isAdminUnauthorized,type AdminSession} from '../../services/admin-api';

export function useAdminHeartbeat(session:AdminSession|null,setSession:Dispatch<SetStateAction<AdminSession|null>>):void{
 // A section switch is NOT logout; only leaving the page closes the bearer.
 // If Android force-kills the WebView, the server will expire it in two minutes.
 useEffect(()=>{
  if(!session)return;
  const token=session.token;
  let live=true,running=false;
  const pulse=()=>{
   if(!live||running||document.hidden||!navigator.onLine)return;
   running=true;
   void adminHeartbeat(token).catch(reason=>{
    if(live&&isAdminUnauthorized(reason))
     setSession(current=>current?.token===token?null:current);
   }).finally(()=>{running=false;});
  };
  const leave=(event:PageTransitionEvent)=>{
   if(!event.persisted)adminCloseOnExit(token);
  };
  pulse();
  const timer=window.setInterval(pulse,25000);
  document.addEventListener('visibilitychange',pulse);
  window.addEventListener('online',pulse);
  window.addEventListener('pagehide',leave);
  return()=>{
   live=false;window.clearInterval(timer);
   document.removeEventListener('visibilitychange',pulse);
   window.removeEventListener('online',pulse);
   window.removeEventListener('pagehide',leave);
  };
 },[session?.token]);
}
