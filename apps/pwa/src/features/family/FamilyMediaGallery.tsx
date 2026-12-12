import {useEffect,useRef,useState,type KeyboardEvent,type TouchEvent} from 'react';
import {HAVANA_V2_DEV_API_BASE_URL,type FamilyMediaItem} from '@havana/shared';
import '../../styles/family/gallery.css';
import PrivateThumbnail from '../shared/PrivateThumbnail';
import {readRetainedMediaByIdentity,retainPrivateMedia,validRetainedMedia,type RetainedMedia} from '../../services/retained-media-cache';

// Private files must be granted by the existing Worker, never loaded from external hosts.
export function familyPrivateMediaUrl(value:string|null|undefined):string|null{
 if(!value)return null;
 try{
  const base=new URL(HAVANA_V2_DEV_API_BASE_URL);
  const url=new URL(value,base);
  if(url.protocol!=='https:'||url.origin!==base.origin||
   !url.pathname.startsWith('/api/family/media/'))return null;
  return url.href;
 }catch{return null;}
}

type ReadyItem={id:string;kind:'photo'|'video';thumbnail:string|null;file:string;alt:string;sizeBytes:number|undefined;mimeType:string|undefined};
function FamilyVideo({file,poster,alt,id,sizeBytes,mimeType,memberToken}:{file:string;poster:string|null;alt:string;id:string;sizeBytes:number|undefined;mimeType:string|undefined;memberToken:string|undefined}){
 const ref=useRef<HTMLVideoElement>(null);
 const [playing,setPlaying]=useState(false);
 const [local,setLocal]=useState('');
 const ready=useRef('');
 const rejected=useRef(false);
 const save=useRef<AbortController|null>(null);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const candidate:RetainedMedia|null=memberToken&&typeof sizeBytes==='number'&&mimeType?{kind:'video',key:'family:'+id,size:sizeBytes,mime:mimeType,url:file}:null;
 const item=candidate&&validRetainedMedia(candidate)?candidate:null;
 const cancelSave=()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null;save.current?.abort();save.current=null;};
 useEffect(()=>{
  const controller=new AbortController();let objectUrl='';
  ready.current='';rejected.current=false;setLocal('');
  if(memberToken&&item)void readRetainedMediaByIdentity(memberToken,item,controller.signal).then(blob=>{
   if(!blob||controller.signal.aborted)return;
   objectUrl=URL.createObjectURL(blob);ready.current=objectUrl;
  });
  const hide=()=>{if(document.hidden)cancelSave();};
  document.addEventListener('visibilitychange',hide);
  return()=>{controller.abort();cancelSave();document.removeEventListener('visibilitychange',hide);ready.current='';if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[memberToken,id,sizeBytes,mimeType,!!item]);
 const retainFinished=()=>{
  setPlaying(false);cancelSave();
  if(!memberToken||!item||local||document.hidden||!navigator.onLine)return;
  const controller=new AbortController();save.current=controller;
  timer.current=setTimeout(()=>{timer.current=null;
   if(!controller.signal.aborted&&ref.current?.ended&&!document.hidden&&navigator.onLine)void retainPrivateMedia(memberToken,item,controller.signal);
  },1500);
 };
 const toggle=()=>{
  const video=ref.current;if(!video)return;
  if(!video.paused){video.pause();return;}
  cancelSave();
  // Only select a prepared local file during a real playback gesture; never
  // interrupt an active stream or delay a cache miss.
  if(ready.current&&!rejected.current&&!local&&(video.currentTime===0||video.ended)){
   video.src=ready.current;setLocal(ready.current);
  }
  void video.play().catch(()=>setPlaying(false));
 };
 return <div className="hn-family-player">
  <video ref={ref} src={local||file} poster={poster||undefined} playsInline preload="metadata"
   aria-label={alt} onPlay={()=>{cancelSave();setPlaying(true);}} onPause={()=>setPlaying(false)}
   onEnded={retainFinished} onClick={toggle} onError={()=>{setPlaying(false);if(local){rejected.current=true;setLocal('');}}}/>
  {!playing&&<button type="button" className="hn-family-center-play"
   aria-label="Reproducir video" onClick={toggle}>▶</button>}
  {playing&&<button type="button" className="hn-family-playing-pause"
   aria-label="Pausar video" onClick={toggle}>Ⅱ</button>}
 </div>;
}

export default function FamilyMediaGallery({items,memberToken,onDelete,onSetCover,onMakePoster}:{items:readonly FamilyMediaItem[];memberToken?:string;onDelete?:(id:string)=>Promise<void>;onSetCover?:(id:string)=>Promise<void>;onMakePoster?:(id:string,sourceUrl:string)=>Promise<void>}){
 const validItems:ReadyItem[]=items.flatMap(item=>{
  const file=familyPrivateMediaUrl(item.fileUrl);
  if(!file||!item.id||!['photo','video'].includes(item.kind))return [];
  return [{
   id:item.id,kind:item.kind,thumbnail:familyPrivateMediaUrl(item.thumbnailUrl),
   file,sizeBytes:item.sizeBytes,mimeType:item.mimeType,alt:item.alt|| (item.kind==='video'?'Video del álbum':'Foto del álbum')
  }];
 });
 const [active,setActive]=useState<number|null>(null);
 const modal=useRef<HTMLDialogElement|null>(null);
 const touchStart=useRef<{x:number;y:number}|null>(null);
 useEffect(()=>{
  const dialog=modal.current;
  if(!dialog)return;
  if(active!==null){if(!dialog.open)dialog.showModal();}
  else if(dialog.open)dialog.close();
 },[active]);
 useEffect(()=>{
  if(active!==null&&active>=validItems.length)setActive(null);
 },[active,validItems.length]);
 if(!validItems.length)return null;
 const current=active!==null?validItems[active]:undefined;
 const advance=(step:number)=>{
  setActive(index=>index===null?null:(index+step+validItems.length)%validItems.length);
 };
 const swipeBegin=(e:TouchEvent<HTMLDivElement>)=>{
  const t=e.changedTouches[0];if(t)touchStart.current={x:t.clientX,y:t.clientY};
 };
 const swipeFinish=(e:TouchEvent<HTMLDivElement>)=>{
  const s=touchStart.current,t=e.changedTouches[0];touchStart.current=null;
  if(!s||!t)return;
  const dx=t.clientX-s.x,dy=t.clientY-s.y;
  if(Math.abs(dx)<65||Math.abs(dx)<Math.abs(dy)*1.5)return;
  if(s.x<25&&dx>100){setActive(null);return;}
  advance(dx<0?1:-1);
 };
 const handleKeys=(event:KeyboardEvent<HTMLDialogElement>)=>{
  if(event.key==='ArrowRight'){event.preventDefault();advance(1);}
  if(event.key==='ArrowLeft'){event.preventDefault();advance(-1);}
 };
 return <div className="hn-family-media-gallery" aria-label="Archivos del álbum">
  <div className="hn-family-media-grid">
   {validItems.map((item,index)=><div key={item.id} className="hn-family-media-thumb">
    <button type="button" className="hn-family-media-open" onClick={()=>setActive(index)}
     aria-label={'Abrir '+item.alt+', '+(index+1)+' de '+validItems.length}>
     {item.thumbnail?(memberToken&&item.kind==='photo'?<PrivateThumbnail token={memberToken}
      cacheKey={'family-photo:'+item.id} src={item.thumbnail} alt="" loading={index<6?'eager':'lazy'} decoding="async"
      fallback={<img src={item.thumbnail} alt="" loading={index<6?'eager':'lazy'} decoding="async"/>}/>:
      <img src={item.thumbnail} alt="" loading={index<6?'eager':'lazy'} decoding="async"/>):
      <span className="hn-family-media-video-fallback" aria-hidden="true">{item.kind==='video'?'▶':'◻'}</span>}
     {item.kind==='video'&&<span className="hn-family-media-play-marker" aria-hidden="true">▶</span>}
    </button>
    {onSetCover&&item.kind==='photo'&&<button type="button"
     className="hn-family-choose-cover" onClick={()=>void onSetCover(item.id)}
     aria-label={'Usar foto '+(index+1)+' como portada'}>Portada</button>}
   </div>)}
  </div>
  <dialog ref={modal} className="hn-family-media-dialog" aria-label="Visor del álbum"
   onClose={()=>setActive(null)} onCancel={()=>setActive(null)} onKeyDown={handleKeys}>
   {current&&<>
    <div className="hn-family-media-dialog-bar">
     <span>{active!+1} / {validItems.length}</span>
     <div className="hn-family-media-dialog-tools">
      {onSetCover&&current.kind==='photo'?<button type="button" className="hn-family-media-action"
       onClick={()=>{setActive(null);void onSetCover(current.id);}}>Portada</button>:null}
      {onMakePoster&&current.kind==='video'&&!current.thumbnail?
       <button type="button" className="hn-family-media-action"
        onClick={()=>{setActive(null);void onMakePoster(current.id,current.file);}}>Crear miniatura</button>:null}
      {onDelete?<button type="button" className="hn-family-media-action"
       onClick={()=>{
        if(!window.confirm('¿Eliminar definitivamente este archivo del álbum?'))return;
        setActive(null);void onDelete(current.id);
       }}>Eliminar</button>:null}
      <button type="button" onClick={()=>setActive(null)} aria-label="Cerrar visor">✕</button>
     </div>
    </div>
    <div className="hn-family-media-stage" key={current.id} onTouchStart={swipeBegin} onTouchEnd={swipeFinish}>
     {current.kind==='photo'?<img src={current.file} alt={current.alt} decoding="async"/>:
      <FamilyVideo file={current.file} poster={current.thumbnail} alt={current.alt} id={current.id}
       sizeBytes={current.sizeBytes} mimeType={current.mimeType} memberToken={memberToken}/>}
    </div>
    <div className="hn-family-media-dialog-nav">
     <button type="button" onClick={()=>advance(-1)} aria-label="Archivo anterior">‹</button>
     <span>{current.alt}</span>
     <button type="button" onClick={()=>advance(1)} aria-label="Archivo siguiente">›</button>
    </div>
   </>}
  </dialog>
 </div>;
}
