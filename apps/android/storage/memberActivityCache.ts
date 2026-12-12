import {useEffect,useLayoutEffect} from 'react';
import {AppState} from 'react-native';
import {configureMemberActivityStorage,setMemberActivitySession,setMemberActivityForeground} from '@havana/shared';
import {readPrivateNativeRecord,writePrivateNativeRecord} from './privateStorage';
const KEY='havana-v2-member-activity-v1';
configureMemberActivityStorage({
 async read(token){
  const raw=await readPrivateNativeRecord(KEY);if(!raw||raw.length>100000)return [];
  const row=JSON.parse(raw);return row.owner===token?row.events:[];
 },
 async write(token,events){
  if(!events.length){const raw=await readPrivateNativeRecord(KEY);if(raw&&JSON.parse(raw).owner===token)await writePrivateNativeRecord(KEY,null);return;}
  await writePrivateNativeRecord(KEY,JSON.stringify({owner:token,events}));
 }
});

export function useNativeMemberActivity(token:string){
 useLayoutEffect(()=>{setMemberActivitySession(token,'android');},[token]);
 useEffect(()=>{
  setMemberActivityForeground(AppState.currentState==='active');
  const sub=AppState.addEventListener('change',state=>setMemberActivityForeground(state==='active'));
  return()=>{sub.remove();setMemberActivityForeground(false);};
 },[]);
}
