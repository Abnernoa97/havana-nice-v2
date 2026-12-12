import {useEffect,useRef} from 'react';
import {privateAudioUrl,type AudioTrack} from '@havana/shared';
import {readRetainedMedia,retainPrivateMedia,type RetainedMedia} from '../../services/retained-media-cache';
function descriptor(track:AudioTrack|null):RetainedMedia|null{
 if(!track)return null;
 const url=privateAudioUrl(track.audioUrl);
 return url&&track.mimeType?{kind:'audio',key:track.id,size:track.sizeBytes,mime:track.mimeType,url}:null;
}
const identity=(p:RetainedMedia)=>p.key+':'+p.size+':'+p.mime;
export function useRetainedAudio(token:string,track:AudioTrack|null,active:boolean,playing:boolean,buffering:boolean){
 const ready=useRef<{id:string;url:string}|null>(null);
 const rejected=useRef(new Set<string>());
 const listened=useRef(new Set<string>());
 const transfer=useRef<AbortController|null>(null);
 const media=descriptor(track),id=media?identity(media):'';
 useEffect(()=>{
  if(!media||!active||rejected.current.has(id))return;
  let alive=true;const controller=new AbortController();
  void readRetainedMedia(token,media,controller.signal).then(blob=>{
   if(!alive||!blob)return;
   if(ready.current?.id===id)return;
   // At most one ready file, independent of the playing element.
   if(ready.current)URL.revokeObjectURL(ready.current.url);
   ready.current={id,url:URL.createObjectURL(blob)};
  });
  return()=>{alive=false;controller.abort();};
 },[token,id,active]);
 // Object URLs live through pause/resume, and are discarded on unmount.
 useEffect(()=>()=>{if(ready.current)URL.revokeObjectURL(ready.current.url);ready.current=null;},[token]);
 useEffect(()=>{
  if(playing&&id)listened.current.add(id);
  if(!media||!active||playing||buffering||!listened.current.has(id)||document.hidden||!navigator.onLine)return;
  const controller=new AbortController();transfer.current=controller;
  const hide=()=>{if(document.hidden)controller.abort();};
  document.addEventListener('visibilitychange',hide);
  const timer=setTimeout(()=>{if(!controller.signal.aborted)void retainPrivateMedia(token,media,controller.signal);},2500);
  return()=>{clearTimeout(timer);controller.abort();document.removeEventListener('visibilitychange',hide);if(transfer.current===controller)transfer.current=null;};
 },[token,id,media?.url,active,playing,buffering]);
 return {
  stop:()=>transfer.current?.abort(),
  source:(item:AudioTrack)=>{const p=descriptor(item);return p&&ready.current?.id===identity(p)&&!rejected.current.has(identity(p))?ready.current.url:null;},
  reject:(item:AudioTrack)=>{const p=descriptor(item);if(p)rejected.current.add(identity(p));}
 };
}
