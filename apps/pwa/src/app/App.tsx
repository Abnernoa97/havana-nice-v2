import {useEffect} from 'react';
import {setMemberActivitySession,flushMemberActivity} from '@havana/shared';
import '../services/member-activity-cache';
import {usePwaChatController} from '../features/chat/usePwaChatController';
import PwaChatSurface from '../features/chat/PwaChatSurface';

// One app entry, one controller; visual modules remain independent.
export default function App(){
  const ui=usePwaChatController();
  const token=ui.session?.token||'';
  useEffect(()=>{setMemberActivitySession(token,'iphone');},[token]);
  useEffect(()=>{const resume=()=>{if(!document.hidden&&navigator.onLine)void flushMemberActivity();};window.addEventListener('online',resume);document.addEventListener('visibilitychange',resume);return()=>{window.removeEventListener('online',resume);document.removeEventListener('visibilitychange',resume);};},[]);
  return <PwaChatSurface ui={ui}/>;
}
