// One native entry. All session/transport state is owned by the controller,
// and all on-screen controls are pure presentation.
import React,{useEffect} from 'react';
import {AppState} from 'react-native';
import {setMemberActivitySession,flushMemberActivity} from '@havana/shared';
import '../storage/memberActivityCache';
import {useNativeChatController} from '../features/chat/useNativeChatController';
import NativeChatSurface from '../features/chat/NativeChatSurface';
export default function App(){
 const ui=useNativeChatController();
 const token=ui.session?.token||'';
 useEffect(()=>{setMemberActivitySession(token,'android');},[token]);
 useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state==='active')void flushMemberActivity();});return()=>sub.remove();},[]);
 return <NativeChatSurface ui={ui}/>;
}
