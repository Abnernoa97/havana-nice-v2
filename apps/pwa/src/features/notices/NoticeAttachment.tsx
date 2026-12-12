import {useEffect,useRef,useState} from 'react';
import {getNoticeAttachment,type MemberNoticeAttachment} from '@havana/shared';
export default function NoticeAttachment({token,id,attachment}:{token:string;id:string;attachment:MemberNoticeAttachment}){
 const root=useRef<HTMLDivElement|null>(null),dialog=useRef<HTMLDialogElement|null>(null);
 const expires=useRef(0);
 const [visible,setVisible]=useState(false),[requested,setRequested]=useState(false),[retry,setRetry]=useState(0);
 const [url,setUrl]=useState(''),[error,setError]=useState(false),[open,setOpen]=useState(false);
 const photo=attachment.kind==='photo';
 useEffect(()=>{
  if(!photo||!root.current)return;
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'120px'});
  observer.observe(root.current);return()=>observer.disconnect();
 },[photo,id]);
 useEffect(()=>{
  setUrl('');setError(false);expires.current=0;
  if(!(photo?visible:requested))return;
  const abort=new AbortController();
  void getNoticeAttachment(token,id,abort.signal).then(result=>{if(!abort.signal.aborted){expires.current=result.expiresAt;setUrl(result.url);}}).catch(()=>{if(!abort.signal.aborted)setError(true);});
  return()=>abort.abort();
 },[token,id,photo,visible,requested,retry]);
 const show=()=>{
  if(photo&&url&&expires.current<=Date.now()+15_000)setRetry(n=>n+1);
  if(!photo){if(requested&&expires.current<=Date.now()+15_000)setRetry(n=>n+1);setRequested(true);}
  setOpen(true);dialog.current?.showModal();
 };
 const close=()=>{setOpen(false);if(!photo)setRequested(false);};
 return <div className="hn-notice-media" ref={root}>
  {photo?(url&&!error?<button type="button" className="hn-notice-photo-open" aria-label="Abrir fotografía a pantalla completa" onClick={show}>
    <img src={url} alt="Fotografía de Administración" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setError(true)}/>
   </button>:error?<button type="button" onClick={()=>setRetry(n=>n+1)}>Volver a cargar archivo</button>:<span role="status">Cargando foto…</span>):
   <button type="button" onClick={show}>▶ Reproducir video</button>}
  <dialog ref={dialog} className="hn-notice-viewer" aria-label="Visor de Administración" onClose={close}>
   {open&&<><div className="hn-notice-full-media">
    {url&&!error?(photo?<img src={url} alt="Fotografía de Administración" referrerPolicy="no-referrer" onError={()=>setError(true)}/>:<video src={url} controls playsInline preload="metadata" onError={()=>setError(true)}/>):
     error?<button type="button" onClick={()=>setRetry(n=>n+1)}>Volver a cargar archivo</button>:<span role="status">Cargando archivo…</span>}
   </div><button className="hn-notice-viewer-close" type="button" aria-label="Cerrar visor" onClick={()=>dialog.current?.close()}>✕</button></>}
  </dialog>
 </div>;
}
