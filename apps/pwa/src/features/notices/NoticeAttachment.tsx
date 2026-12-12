import {useEffect,useRef,useState} from 'react';
import {getNoticeAttachment,type MemberNoticeAttachment} from '@havana/shared';
export default function NoticeAttachment({token,id,attachment}:{token:string;id:string;attachment:MemberNoticeAttachment}){
 const root=useRef<HTMLDivElement|null>(null);
 const [visible,setVisible]=useState(false),[requested,setRequested]=useState(false),[retry,setRetry]=useState(0);
 const [url,setUrl]=useState(''),[error,setError]=useState(false);
 const photo=attachment.kind==='photo';
 useEffect(()=>{
  if(!photo||!root.current)return;
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'120px'});
  observer.observe(root.current);return()=>observer.disconnect();
 },[photo,id]);
 useEffect(()=>{
  setUrl('');setError(false);
  if(!(photo?visible:requested))return;
  const abort=new AbortController();
  void getNoticeAttachment(token,id,abort.signal).then(result=>{if(!abort.signal.aborted)setUrl(result.url);}).catch(()=>{if(!abort.signal.aborted)setError(true);});
  return()=>abort.abort();
 },[token,id,photo,visible,requested,retry]);
 return <div className="hn-notice-media" ref={root}>
  {url&&!error?(photo?<img src={url} alt="Fotografía de Administración" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setError(true)}/>:<video src={url} controls playsInline preload="metadata" onError={()=>setError(true)}/>):
   error?<button type="button" onClick={()=>setRetry(n=>n+1)}>Volver a cargar archivo</button>:
   photo||requested?<span role="status">Cargando {photo?'foto':'video'}…</span>:<button type="button" onClick={()=>setRequested(true)}>▶ Reproducir video</button>}
 </div>;
}
