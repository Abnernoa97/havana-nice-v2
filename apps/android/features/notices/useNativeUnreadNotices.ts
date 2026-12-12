import {useEffect,useMemo,useRef,useSyncExternalStore} from 'react';
import {AppState,Image} from 'react-native';
import * as Notifications from 'expo-notifications';
import {getMemberNotices,getNoticeAttachment,markMemberNoticesRead,MemberNoticeApiError,confirmedReadNoticeIds,presentedAndroidNoticeId,
 HAVANA_V2_DEV_API_BASE_URL as API,type MemberNoticeInbox} from '@havana/shared';
import {createNativeNoticeInbox,createNoticePhotoPool} from './native-notice-inbox';

const EMPTY:MemberNoticeInbox={items:[],unread:0};
// Foreground inbox + badge only. FCM registration and locked-screen delivery
// remain exclusively owned by useNativePush in the authenticated Chat shell.
export function useNativeUnreadNotices(token:string,revision:number,visible:boolean){
 const store=useMemo(()=>createNativeNoticeInbox(
  signal=>getMemberNotices(token,API,signal),
  (id,scope)=>markMemberNoticesRead(token,id,API,scope),
  error=>error instanceof MemberNoticeApiError&&(error.status===401||error.status===403)
 ),[token]);
 const photoPool=useMemo(()=>createNoticePhotoPool((id,signal)=>getNoticeAttachment(token,id,signal),url=>Image.prefetch(url)),[token]);
 const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot);
 useEffect(()=>()=>photoPool.clear(),[photoPool]);
 useEffect(()=>{if(AppState.currentState==='active')photoPool.warm(snapshot.inbox);},[photoPool,snapshot.inbox]);
 const previous=useRef({store,revision});
 // Read confirmations are authoritative; never dismiss every notification.
 useEffect(()=>{
  if(!snapshot.inbox||AppState.currentState!=='active')return;
  let live=true;
  const ids=confirmedReadNoticeIds(snapshot.inbox);
  if(!ids.size)return;
  const reconcile=async()=>{
   try{
    const shown=await Notifications.getPresentedNotificationsAsync();
    if(!live)return;
    await Promise.all(shown.filter(n=>ids.has(presentedAndroidNoticeId(n.request.identifier,n.request.content.data)??''))
     .map(n=>live?Notifications.dismissNotificationAsync(n.request.identifier).catch(()=>{}):Promise.resolve()));
   }catch{/* OS may deny enumeration; do not change the inbox. */}
  };
  void reconcile();
  const sub=Notifications.addNotificationReceivedListener(()=>void reconcile());
  return()=>{live=false;sub.remove();};
 },[snapshot.inbox,token]);
 useEffect(()=>{
  let fallback:ReturnType<typeof setInterval>|null=null;
  const update=(state:string|null|undefined)=>{
   store.setActive(state==='active');
   if(fallback!==null){clearInterval(fallback);fallback=null;}
   if(state==='active'){
    void store.refresh(true);
    fallback=setInterval(()=>{if(AppState.currentState==='active')void store.refresh(true);},30_000);
   }
  };
  update(AppState.currentState);
  const listener=AppState.addEventListener('change',update);
  return()=>{store.setActive(false);listener.remove();if(fallback!==null)clearInterval(fallback);};
 },[store]);
 useEffect(()=>{
  const old=previous.current;previous.current={store,revision};
  if(old.store===store&&old.revision!==revision)void store.refresh(true);
 },[store,revision]);
 useEffect(()=>{if(visible)void store.refresh();},[store,visible]);
 useEffect(()=>{
  const sub=Notifications.addNotificationReceivedListener(notification=>{
   if(AppState.currentState==='active'&&notification.request.content.data?.kind==='admin.announcement')void store.refresh(true);
  });
  return()=>sub.remove();
 },[store]);
 const inbox=snapshot.inbox??EMPTY;
 return {inbox,unread:Math.max(0,Math.min(99,inbox.unread)),
  loading:snapshot.loading,error:snapshot.error,marking:snapshot.marking,
  refresh:store.refresh,mark:store.mark,photoPool};
}
export type NativeNoticeActivity=ReturnType<typeof useNativeUnreadNotices>;
