import {useEffect,useRef,useState} from 'react';
import {privateAudioUrl,type AudioTrack} from '@havana/shared';
import {readRetainedMediaByIdentity,retainPrivateMedia,type RetainedMedia,type RetainedMediaIdentity} from '../../services/retained-media-cache';
function descriptor(track:AudioTrack|null):RetainedMediaIdentity|null{
 if(!track)return null;
 return track.mimeType?{kind:'audio',key:track.id,size:track.sizeBytes,mime:track.mimeType}:null;
}
const identity=(p:RetainedMediaIdentity)=>p.key+':'+p.size+':'+p.mime;
export function useRetainedAudio(token:string,track:AudioTrack|null,active:boolean,playing:boolean,buffering:boolean){
 const ready=useRef<{id:string;url:string}|null>(null);
 const rejected=useRef(new Set<string>());
 const listened=useRef(new Set<string>());
 const transfer=useRef<AbortController|null>(null);
 const item=descriptor(track),url=privateAudioUrl(track?.audioUrl||null);
 const media:RetainedMedia|null=item&&url?{...item,url}:null;
 const id=item?identity(item):'';
 const [offlineReady,setOfflineReady]=useState('');
 useEffect(()=>{
  if(!item||!active||rejected.current.has(id))return;
  if(!url)setOfflineReady('');
  let alive=true;const controller=new AbortController();
  void readRetainedMediaByIdentity(token,item,controller.signal).then(blob=>{
   if(!alive||!blob)return;
   if(ready.current?.id===id){if(!url)setOfflineReady(id);return;}
   // At most one ready file, independent of the playing element.
   if(ready.current)URL.revokeObjectURL(ready.current.url);
   ready.current={id,url:URL.createObjectURL(blob)};
   if(!url)setOfflineReady(id);
  });
  return()=>{alive=false;controller.abort();};
 },[token,id,active,!!url]);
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
  offlineReady:!url&&id!==''&&offlineReady===id,
  stop:()=>transfer.current?.abort(),
  source:(item:AudioTrack)=>{const p=descriptor(item);return p&&ready.current?.id===identity(p)&&!rejected.current.has(identity(p))?ready.current.url:null;},
  reject:(item:AudioTrack)=>{const p=descriptor(item);if(p)rejected.current.add(identity(p));}
 };
}
