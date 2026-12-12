import {useEffect,useMemo,useRef,useSyncExternalStore} from 'react';
import {createMemberNoticeInbox,getMemberNotices,markMemberNoticesRead,MemberNoticeApiError,confirmedReadNoticeIds,HAVANA_V2_DEV_API_BASE_URL as API,type MemberNoticeInbox,type MemberNoticeActivity} from '@havana/shared';
const EMPTY:MemberNoticeInbox={items:[],unread:0};
export function usePwaUnreadNotices(token:string|undefined,revision:number,visible:boolean):MemberNoticeActivity{
 const store=useMemo(()=>createMemberNoticeInbox(
  signal=>token?getMemberNotices(token,API,signal):Promise.resolve(EMPTY),
  (id,scope)=>token?markMemberNoticesRead(token,id,API,scope):Promise.resolve(),
  error=>error instanceof MemberNoticeApiError&&(error.status===401||error.status===403)
 ),[token]);
 const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot);
 const previous=useRef({store,revision});
 useEffect(()=>{
  if(!token||!snapshot.inbox||document.hidden||!navigator.serviceWorker)return;
  let live=true;
  const ids=confirmedReadNoticeIds(snapshot.inbox);
  if(!ids.size)return;
  void (async()=>{
   try{
    const registration=await navigator.serviceWorker.getRegistration();
    if(!live||!registration||typeof registration.getNotifications!=='function')return;
    const shown=await registration.getNotifications();
    if(!live)return;
    for(const notice of shown)if(ids.has(notice.tag))notice.close();
   }catch{/* WebKit may restrict notification-center enumeration. */}
  })();
  return()=>{live=false;};
 },[snapshot.inbox,token]);
 useEffect(()=>{
  if(!token)return;
  const update=()=>{const active=!document.hidden&&navigator.onLine;store.setActive(active);if(active)void store.refresh(true);};
  update();
  document.addEventListener('visibilitychange',update);
  window.addEventListener('focus',update);
  window.addEventListener('online',update);
  window.addEventListener('offline',update);
  const polling=setInterval(()=>{if(!document.hidden&&navigator.onLine)void store.refresh(true);},30_000);
  return()=>{store.setActive(false);clearInterval(polling);document.removeEventListener('visibilitychange',update);window.removeEventListener('focus',update);window.removeEventListener('online',update);window.removeEventListener('offline',update);};
 },[store,token]);
 useEffect(()=>{const old=previous.current;previous.current={store,revision};if(old.store===store&&old.revision!==revision)void store.refresh(true);},[store,revision]);
 useEffect(()=>{if(visible)void store.refresh();},[store,visible]);
 return {inbox:snapshot.inbox??EMPTY,loading:snapshot.loading,error:snapshot.error,marking:snapshot.marking,refresh:store.refresh,mark:store.mark};
}
