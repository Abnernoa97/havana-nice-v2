// Fullscreen private photo/video gallery. The cached chat preview paints first,
// original decoding happens behind it, and nearby R2 grants are warmed privately.
import {useEffect,useRef,useState,type TouchEvent} from 'react';
import {createPortal} from 'react-dom';
import {requestChatMediaUrl,chatVideoPosterUrl} from './chat-media-grant';
import {keepChatGrantsForToken,type ChatGalleryGrantScope} from './chat-gallery-grant-scope';
import {peekChatPhotoPreview,loadChatPhotoPreview} from './chat-photo-thumbnail-cache';
import type {ChatMedia} from './chat-media-types';
import {readRetainedMediaByIdentity,retainPrivateMedia,validRetainedMedia,type RetainedMediaIdentity} from '../../services/retained-media-cache';
import './chat-media-gallery.css';

function Frame({media,token,warmUrl,retainVideo=false}:{media:ChatMedia;token:string;warmUrl?:string|undefined;retainVideo?:boolean}){
 const [url,setUrl]=useState(''),[cover,setCover]=useState('');
 const [loaded,setLoaded]=useState(false),[error,setError]=useState('');
 const [remote,setRemote]=useState('');
 const [local,setLocal]=useState(false);
 const save=useRef<AbortController|null>(null);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const video=useRef<HTMLVideoElement|null>(null);
 const identity:RetainedMediaIdentity|null=retainVideo&&media.kind==='video'?{kind:'video',key:media.assetId,size:media.sizeBytes,mime:media.mimeType}:null;
 const cancelSave=()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null;save.current?.abort();save.current=null;};
 const retainFinished=()=>{
  cancelSave();if(!identity||!remote||local||document.hidden||!navigator.onLine)return;
  const item={...identity,url:remote};if(!validRetainedMedia(item))return;
  const controller=new AbortController();save.current=controller;
  timer.current=setTimeout(()=>{timer.current=null;
   if(!controller.signal.aborted&&video.current?.ended&&!document.hidden&&navigator.onLine)void retainPrivateMedia(token,item,controller.signal);
  },1500);
 };
 useEffect(()=>{
  const abort=new AbortController();let live=true,objectUrl='',videoObject='';
  setUrl('');setCover('');setLoaded(false);setError('');setRemote('');setLocal(false);
  let ready:Blob|null=null;
  const cached=identity?readRetainedMediaByIdentity(token,identity,abort.signal).then(blob=>{ready=blob;return blob;}):Promise.resolve(null);
  const showLocal=(blob:Blob)=>{videoObject=URL.createObjectURL(blob);setLocal(true);setUrl(videoObject);};
  const hide=()=>{if(document.hidden)cancelSave();};
  document.addEventListener('visibilitychange',hide);
  const showPreview=(blob:Blob|null)=>{
   if(!live||!blob)return;
   objectUrl=URL.createObjectURL(blob);setCover(objectUrl);
  };
  const quick=peekChatPhotoPreview(token,media);
  if(quick)showPreview(quick);
  else void loadChatPhotoPreview(token,media).then(showPreview).catch(()=>{});
  void (async()=>{
   if(identity&&!navigator.onLine){
    const blob=await cached;if(!live||abort.signal.aborted)return;
    if(blob)showLocal(blob);else setError('Video no guardado · necesita conexión');return;
   }
   const signed=warmUrl||await requestChatMediaUrl(media.assetId,token,abort.signal);
   if(!live||abort.signal.aborted)return;
   setRemote(signed);
   // No waiting on IndexedDB when the authorized direct source is ready.
   if(ready&&identity)showLocal(ready);else setUrl(signed);
   if(media.kind==='photo'){
    // Do not swap the small cover for an undecoded full-size remote image.
    const image=new Image();
    image.onload=()=>{if(live)setLoaded(true);};
    image.onerror=()=>{if(live)setError('No se pudo visualizar el original.');};
    image.src=signed;
   }
  })().catch(()=>{if(live&&!abort.signal.aborted)setError('Archivo no disponible');});
  return()=>{
   live=false;abort.abort();cancelSave();document.removeEventListener('visibilitychange',hide);
   if(objectUrl)URL.revokeObjectURL(objectUrl);
   if(videoObject)URL.revokeObjectURL(videoObject);
  };
 },[media.assetId,media.kind,media.sizeBytes,media.mimeType,token,warmUrl,retainVideo]);
 if(media.kind==='photo'){
  const showing=loaded?url:cover;
  return <div className="hn-gallery-photo-surface">
   {showing?<img className="hn-gallery-image" src={showing} alt="Foto del chat" draggable={false}/>:
    <span className="hn-gallery-loading" role="status">{error||'Abriendo fotografía…'}</span>}
   {error&&cover&&<span className="hn-gallery-photo-hint">Vista previa disponible</span>}
  </div>;
 }
 const poster=cover||(remote?chatVideoPosterUrl(remote):'');
 return <div className="hn-gallery-video">
  {url?<video ref={video} key={url} src={url} preload="metadata" playsInline controls
    onPlay={cancelSave} onEnded={retainFinished}
    poster={poster||undefined} className="hn-gallery-video-native"
    onError={()=>{if(local&&remote){setLocal(false);setUrl(remote);}else setError('Este video no puede reproducirse en Safari con su formato actual.');}}/>:
    poster?<img className="hn-gallery-video-poster" src={poster} alt="Vista previa del video"/>:
    <span className="hn-gallery-loading" role="status">Preparando video…</span>}
  {error&&<span className="hn-gallery-video-error" role="alert">{error}</span>}
 </div>;
}
export default function ChatMediaGallery({items,initial,token,onClose,retainVideo=false}:{
 items:ChatMedia[];initial:number;token:string;onClose:()=>void;retainVideo?:boolean;
}){
 const [index,setIndex]=useState(initial);
 const [,setRevision]=useState(0);
 const grants=useRef<ChatGalleryGrantScope>({owner:token,entries:new Map()});
 keepChatGrantsForToken(grants.current,token);
 const start=useRef<{x:number;y:number}|null>(null);
 const turn=(delta:number)=>setIndex(i=>Math.max(0,Math.min(items.length-1,i+delta)));
 // Warming just the neighboring grant removes a round trip on the next swipe.
 // Signed URLs stay in this mounted viewer only and expire after eight minutes.
 useEffect(()=>{
  const abort=new AbortController();
  for(const pos of [index-1,index+1]){
   const media=items[pos];if(!media)continue;
   const prior=grants.current.entries.get(media.assetId);
   if(prior&&Date.now()-prior.at<8*60*1000)continue;
   void requestChatMediaUrl(media.assetId,token,abort.signal).then(url=>{
    if(abort.signal.aborted||grants.current.owner!==token)return;
    grants.current.entries.set(media.assetId,{url,at:Date.now()});setRevision(n=>n+1);
   }).catch(()=>{});
  }
  return()=>abort.abort();
 },[index,items,token]);
 useEffect(()=>{
  const previous=document.body.style.overflow;document.body.style.overflow='hidden';
  const key=(event:KeyboardEvent)=>{
   if(event.key==='Escape')onClose();
   else if(event.key==='ArrowLeft')turn(-1);
   else if(event.key==='ArrowRight')turn(1);
  };
  document.addEventListener('keydown',key);
  return()=>{document.body.style.overflow=previous;document.removeEventListener('keydown',key);};
 },[onClose,items.length]);
 const touchStart=(event:TouchEvent<HTMLDivElement>)=>{
  if((event.target as Element).closest?.('input,video')){start.current=null;return;}
  const t=event.touches[0];if(t)start.current={x:t.clientX,y:t.clientY};
 };
 const touchEnd=(event:TouchEvent<HTMLDivElement>)=>{
  const begin=start.current,t=event.changedTouches[0];start.current=null;
  if(!begin||!t)return;
  const dx=t.clientX-begin.x,dy=t.clientY-begin.y;
  if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.2)turn(dx<0?1:-1);
 };
 const item=items[index],warm=item&&grants.current.entries.get(item.assetId);
 return createPortal(<div className="hn-gallery-overlay" role="dialog"
  aria-modal="true" aria-label="Galería de fotos y videos"
  onTouchStart={touchStart} onTouchEnd={touchEnd} onTouchCancel={()=>{start.current=null;}}>
  <button type="button" className="hn-gallery-close" aria-label="Cerrar galería" onClick={onClose}>×</button>
  <span className="hn-gallery-count">{index+1}/{items.length}</span>
  {item&&<Frame key={item.assetId} media={item} token={token} retainVideo={retainVideo}
   warmUrl={warm&&Date.now()-warm.at<8*60*1000?warm.url:undefined}/>}
 </div>,document.body);
}
