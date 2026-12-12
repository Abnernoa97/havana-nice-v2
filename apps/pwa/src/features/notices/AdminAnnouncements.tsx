import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {adminAnnouncements,adminSendAnnouncement,adminUploadAnnouncementMedia,adminAnnouncementDetails,adminAnnouncementMedia,adminEditAnnouncement,adminDeleteAnnouncement,isAdminUnauthorized,type AdminMember,type AdminAnnouncement} from '../../services/admin-api';
import './member-notices.css';

type Mode={kind:'create'}|{kind:'view'|'edit'|'delete';item:AdminAnnouncement};
function NoticeIcon({kind}:{kind:'edit'|'delete'|'close'|'plus'|'mail'}){
 const paths={edit:'M12 20h9 M16 4l4 4L9 19l-5 1 1-5z',delete:'M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v7m4-7v7',close:'M6 6l12 12M18 6L6 18',plus:'M12 5v14M5 12h14',mail:'M3 5h18v14H3z M3 6l9 7 9-7'};
 return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]}/></svg>;
}
function AdminMedia({token,item,onExpired,preview=false}:{token:string;item:AdminAnnouncement;onExpired:()=>void;preview?:boolean}){
 const [url,setUrl]=useState(''),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0);
 const root=useRef<HTMLDivElement|null>(null),[visible,setVisible]=useState(!preview);
 const photo=item.attachment?.kind==='photo';
 useEffect(()=>{
  if(!preview||!photo||!root.current)return;
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'100px'});
  observer.observe(root.current);return()=>observer.disconnect();
 },[preview,photo]);
 useEffect(()=>{
  if(!item.attachment||!visible||(preview&&!photo))return;
  const ctl=new AbortController();let objectUrl='';
  setFailed(false);setUrl('');
  void adminAnnouncementMedia(token,item.broadcast_id,ctl.signal).then(blob=>{
   if(!ctl.signal.aborted){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}
  }).catch(e=>{if(!ctl.signal.aborted){if(isAdminUnauthorized(e))onExpired();else setFailed(true);}});
  return()=>{ctl.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[token,item.broadcast_id,item.attachment,visible,preview,photo,retry,onExpired]);
 if(!item.attachment)return null;
 return <div className="hn-admin-notice-media" ref={root}>
  {preview&&!photo?<span>▶ Video adjunto</span>:failed?<button type="button" onClick={()=>setRetry(n=>n+1)}>Volver a cargar archivo</button>:
   url?(photo?<img src={url} alt="Fotografía de Administración" loading="lazy" decoding="async"/>:<video src={url} controls playsInline preload="metadata"/>):<span role="status">Cargando {photo?'foto':'video'}…</span>}
 </div>;
}
export default function AdminAnnouncements({token,members,onExpired}:{token:string;members:AdminMember[];onExpired:()=>void}){
 const active=members.filter(item=>item.active===1);
 const [selected,setSelected]=useState<string[]>([]);
 const [message,setMessage]=useState(''),[link,setLink]=useState('');
 const [file,setFile]=useState<File|null>(null),[uploading,setUploading]=useState(false);
 const input=useRef<HTMLInputElement|null>(null),staged=useRef<{file:File;id:string}|null>(null);
 const [history,setHistory]=useState<AdminAnnouncement[]>([]),[mode,setMode]=useState<Mode|null>(null);
 const [details,setDetails]=useState<{name:string;readAt:number|null}[]>([]);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[loadingOlder,setLoadingOlder]=useState(false);
 const [nextCursor,setNextCursor]=useState<string|null>(null);
 const olderFlight=useRef(false);
 const [error,setError]=useState(''),[success,setSuccess]=useState('');
 const dialog=useRef<HTMLDialogElement|null>(null),launch=useRef<HTMLElement|null>(null),request=useRef(0);
 const refresh=useCallback(async()=>{
  const seq=++request.current;
  olderFlight.current=false;setLoadingOlder(false);
  try{const result=await adminAnnouncements(token);if(seq===request.current){setHistory(result.items);setNextCursor(result.nextCursor||null);}}
  catch(e){if(seq===request.current){if(isAdminUnauthorized(e))onExpired();else setError('No se pudo cargar el historial de avisos.');}}
  finally{if(seq===request.current)setLoading(false);}
 },[token,onExpired]);
 useEffect(()=>{void refresh();return()=>{request.current++;};},[refresh]);
 const loadOlder=async()=>{
  if(!nextCursor||olderFlight.current||busy)return;
  const seq=request.current,cursor=nextCursor;olderFlight.current=true;setLoadingOlder(true);setError('');
  try{const result=await adminAnnouncements(token,cursor);if(seq===request.current){
   setHistory(old=>{const known=new Set(old.map(x=>x.broadcast_id));return [...old,...result.items.filter(x=>!known.has(x.broadcast_id))];});
   setNextCursor(result.nextCursor||null);
  }}catch(e){if(seq===request.current){if(isAdminUnauthorized(e))onExpired();else setError('No se pudieron cargar las notificaciones anteriores.');}}
  finally{if(seq===request.current){olderFlight.current=false;setLoadingOlder(false);}}
 };
 const close=()=>{if(busy)return;dialog.current?.close();setMode(null);setError('');launch.current?.focus();};
 const open=(next:Mode)=>{
  if(busy)return;
  launch.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  setError('');setSuccess('');setDetails([]);setMode(next);setFile(null);staged.current=null;
  if(next.kind==='create'){setMessage('');setLink('');setSelected(active.map(x=>x.actor_id));}
  else{setMessage(next.item.message);setLink(next.item.url||'');}
  dialog.current?.showModal();
 };
 useEffect(()=>{
  if(mode?.kind!=='view')return;
  let current=true;void adminAnnouncementDetails(token,mode.item.broadcast_id).then(v=>{if(current)setDetails(v.recipients);}).catch(e=>{if(current&&isAdminUnauthorized(e))onExpired();});
  return()=>{current=false;};
 },[mode,token,onExpired]);
 const submit=async(event:FormEvent)=>{
  event.preventDefault();
  if(busy||!mode||mode.kind==='view')return;
  if(mode.kind==='create'&&((!message.trim()&&!file)||!selected.length))return;
  if(mode.kind==='edit'&&!message.trim())return;
  setBusy(true);setError('');setSuccess('');
  try{
   if(mode.kind==='delete'){
    await adminDeleteAnnouncement(token,mode.item.broadcast_id);
    setHistory(old=>old.filter(x=>x.broadcast_id!==mode.item.broadcast_id));
    setSuccess('Notificación eliminada.');
   }else if(mode.kind==='edit'){
    await adminEditAnnouncement(token,mode.item.broadcast_id,{message:message.trim(),url:link.trim()});
    setSuccess('Cambios guardados.');
   }else{
    let attachmentId:string|undefined;
    if(file){
     if(staged.current?.file===file)attachmentId=staged.current.id;
     else{setUploading(true);const saved=await adminUploadAnnouncementMedia(token,file);attachmentId=saved.id;staged.current={file,id:saved.id};setUploading(false);}
    }
    const result=await adminSendAnnouncement(token,{message:message.trim(),url:link.trim(),recipientIds:selected,...(attachmentId?{attachmentId}:{})});
    setSuccess('Notificación enviada a '+result.recipients+' integrante(s).');
   }
   dialog.current?.close();setMode(null);setFile(null);staged.current=null;launch.current?.focus();await refresh();
  }catch(e){if(isAdminUnauthorized(e))onExpired();setError(e instanceof Error?e.message:'No se pudo completar la acción.');}
  finally{setBusy(false);setUploading(false);}
 };
 return <section className="hn-admin-notices hn-admin-notice-workspace" aria-label="Notificaciones para el equipo">
  <div className="hn-admin-notice-create"><button type="button" className="hn-admin-notice-send" onClick={()=>open({kind:'create'})}><NoticeIcon kind="plus"/> Crear notificación</button></div>
  {!mode&&error&&<p role="alert" className="a-admin-error">{error}</p>}
  {success&&<p role="status" className="a-cal-notice">{success}</p>}
  <section className="hn-admin-notice-sent" aria-label="Notificaciones enviadas">
   <h2>Enviadas</h2>
   {loading?<p role="status" className="hn-notices-empty">Cargando notificaciones…</p>:!history.length?<p className="hn-notices-empty">Sin notificaciones.</p>:
    <div className="hn-notices-list">{history.map(item=><article key={item.broadcast_id} className="hn-notice hn-admin-sent-item">
     <button className="hn-admin-notice-open" type="button" onClick={()=>open({kind:'view',item})} aria-label={'Abrir notificación: '+item.message}>
      <span className="hn-admin-notice-mark"><NoticeIcon kind="mail"/></span>
      <span className="hn-notice-copy"><strong>HAVANA NICE · Administración</strong><span className="hn-admin-notice-text">{item.message}</span>
       <small>{new Date(item.createdAt).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})} · {item.recipients} destinatario(s)</small>
       {item.url&&<span className="hn-admin-notice-link-hint">Enlace adjunto ↗</span>}
      </span>
     </button>
     {item.attachment&&<AdminMedia token={token} item={item} onExpired={onExpired} preview/>}
     <div className="hn-admin-notice-actions">
      <button type="button" aria-label="Editar notificación" title="Editar notificación" onClick={()=>open({kind:'edit',item})}><NoticeIcon kind="edit"/></button>
      <button type="button" className="hn-admin-notice-danger" aria-label="Eliminar notificación" title="Eliminar notificación" onClick={()=>open({kind:'delete',item})}><NoticeIcon kind="delete"/></button>
     </div>
    </article>)}</div>}
   {nextCursor&&<button type="button" className="hn-admin-notice-send" disabled={loadingOlder||busy} onClick={()=>void loadOlder()}>{loadingOlder?'Cargando…':'Ver notificaciones anteriores'}</button>}
  </section>
  <dialog className="hn-admin-notice-dialog" ref={dialog} aria-labelledby="hn-notice-dialog-title" onCancel={e=>{e.preventDefault();close();}}>
   {mode&&<><header><h2 id="hn-notice-dialog-title">{mode.kind==='create'?'Crear notificación':mode.kind==='view'?'Notificación enviada':mode.kind==='edit'?'Editar notificación':'Eliminar notificación'}</h2>
    <button type="button" className="hn-admin-notice-close" aria-label="Cerrar" disabled={busy} onClick={close}><NoticeIcon kind="close"/></button></header>
    {mode.kind==='view'?<article className="hn-notice hn-notice-with-media">
     <div className="hn-notice-copy"><strong>HAVANA NICE · Administración</strong><p>{mode.item.message}</p>
      {mode.item.attachment&&<AdminMedia token={token} item={mode.item} onExpired={onExpired}/>}
      {mode.item.url.startsWith('https://')&&<a className="hn-notice-external-link" href={mode.item.url} target="_blank" rel="noopener noreferrer">Abrir enlace ↗</a>}
      <small>{new Date(mode.item.createdAt).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})}</small>
     </div><div className="hn-admin-recipient-status"><strong>Destinatarios · {mode.item.recipients}</strong>{details.map((d,i)=><div key={i}><span>{d.name}</span><small>{d.readAt?'Leída':'Pendiente'}</small></div>)}</div>
    </article>:<form onSubmit={e=>void submit(e)}>
     {mode.kind==='delete'?<><p>¿Eliminar esta notificación del historial y de la aplicación de los destinatarios?</p><p className="hn-admin-notice-help">No se pueden retirar avisos que ya aparecieron en la pantalla del teléfono.</p><button type="submit" className="hn-admin-notice-send hn-admin-notice-delete-confirm" disabled={busy}>{busy?'Eliminando…':'Eliminar notificación'}</button></>:<>
      <label htmlFor="hn-notice-message">Mensaje</label>
      <textarea id="hn-notice-message" rows={4} maxLength={160} required={mode.kind==='edit'||!file} disabled={busy} value={message} onChange={e=>setMessage(e.target.value)} placeholder="Escribe el aviso para los músicos…"/>
      <label htmlFor="hn-notice-url">Enlace (opcional)</label>
      <input id="hn-notice-url" type="url" inputMode="url" placeholder="https://" value={link} disabled={busy} onChange={e=>setLink(e.target.value)}/>
      {mode.kind==='create'?<>
       <label htmlFor="hn-notice-media">Foto o video (opcional)</label>
       <input ref={input} id="hn-notice-media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/quicktime,video/webm" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);staged.current=null;setError('');}}/>
       {file&&<p>{file.name} <button type="button" disabled={busy} onClick={()=>{setFile(null);staged.current=null;if(input.current)input.current.value='';}}>Quitar</button></p>}
       <div className="hn-admin-notice-head"><strong>Destinatarios · {selected.length}</strong><div><button type="button" disabled={busy} onClick={()=>setSelected(active.map(p=>p.actor_id))}>Todos</button><button type="button" disabled={busy} onClick={()=>setSelected([])}>Ninguno</button></div></div>
       <div className="hn-admin-notice-recipients">{active.map(person=><label key={person.actor_id}><input type="checkbox" disabled={busy} checked={selected.includes(person.actor_id)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,person.actor_id]:prev.filter(id=>id!==person.actor_id))}/>{person.display_name}</label>)}</div>
      </>:<><p className="hn-admin-notice-help">Se conservan los destinatarios, el archivo original y la fecha de envío.</p>{mode.item.attachment&&<AdminMedia token={token} item={mode.item} onExpired={onExpired} preview/>}</>}
      <button className="hn-admin-notice-send" type="submit" disabled={busy||(mode.kind==='create'?(!message.trim()&&!file)||!selected.length:!message.trim())}>{uploading?'Subiendo archivo…':busy?'Guardando…':mode.kind==='edit'?'Guardar cambios':'Enviar notificación'}</button>
     </>}
    </form>}
    {error&&<p role="alert" className="a-admin-error">{error}</p>}
   </>}
  </dialog>
 </section>;
}
