import {lazy,Suspense,useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {getCalendarEvents,calendarDate,calendarEventCompleted,CalendarHttpError,HAVANA_V2_DEV_API_BASE_URL,type CalendarEvent,type CalendarEventInput} from '@havana/shared';
const AdminCalendarMemories=lazy(()=>import('./AdminCalendarMemories'));
import './calendar-memories.css';
import {adminCreateCalendarEvent,adminUpdateCalendarEvent,adminDeleteCalendarEvent,
 type AdminMember,isAdminUnauthorized} from '../../services/admin-api';
import {watchCalendar} from '../../services/calendar-live';
import AdminBulkAssignment from './AdminBulkAssignment';
type Props={token:string;members:AdminMember[];onExpired:()=>void};
const empty=():CalendarEventInput=>({
 date:'',timeZone:'America/Mexico_City',title:'',venue:'',city:'',callTime:'',soundcheckTime:'',
 arrivalTime:'',showTime:'',endTime:'',wardrobe:'',details:'',contactName:'',
 contactPhone:'',notes:'',mapUrl:'',status:'confirmed',statusText:'',recipientIds:[]
});
// All user-editable fields are plain text; no pickers, masks, or suggestions.
const fields:[keyof CalendarEventInput,string][]=[
 ['title','Evento / nombre'],['date','Fecha'],['venue','Lugar / venue'],['city','Ciudad'],
 ['callTime','Hora de llamada'],['soundcheckTime','Prueba de sonido'],
 ['arrivalTime','Hora de llegada'],['showTime','Show'],['endTime','Hora de fin'],
 ['wardrobe','Vestuario'],['contactName','Contacto'],['contactPhone','Teléfono'],
 ['mapUrl','Google Maps'],['statusText','Estado']
];
export default function AdminCalendar({token,members,onExpired}:Props){
 const [events,setEvents]=useState<CalendarEvent[]>([]);
 const [form,setForm]=useState<CalendarEventInput>(empty);
 const [editing,setEditing]=useState<CalendarEvent|null>(null);
 const [draftOpen,setDraftOpen]=useState(false);
 const [expanded,setExpanded]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [revision,setRevision]=useState(0);
 const requestId=useRef(0);
 const editFormRef=useRef<HTMLFormElement|null>(null);
 const pending=useRef<AbortController|null>(null);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 // AdminChatAccess owns the single realtime member directory. A Calendar
 // invalidation must not refetch it or create a second roster cache.
 const active=members.filter(p=>p.active===1);
 const refresh=useCallback(async()=>{
  // Calendar notifications supersede older HTTP responses (also during rapid edits).
  pending.current?.abort();
  const controller=new AbortController();pending.current=controller;
  const request=++requestId.current;
  try{
   const dates=await getCalendarEvents(token,HAVANA_V2_DEV_API_BASE_URL,true,controller.signal);
   if(request!==requestId.current||controller.signal.aborted)return;
   setEvents(dates);setError('');
  }catch(e){
   if(request!==requestId.current||controller.signal.aborted)return;
   if(e instanceof CalendarHttpError&&e.status===401||isAdminUnauthorized(e))onExpired();
   else setError(e instanceof Error?e.message:'No fue posible cargar Calendario.');
  }finally{
   if(pending.current===controller)pending.current=null;
   if(request===requestId.current&&!controller.signal.aborted)setLoading(false);
  }
 },[token,onExpired]);
 useEffect(()=>{
  const update=(reason?:'fallback'|'changed'|'repertoire')=>{if(!document.hidden&&navigator.onLine){if(reason!=='fallback')setRevision(n=>n+1);void refresh();}};
  update();
  const stop=watchCalendar(token,true,update);
  return()=>{stop();pending.current?.abort();pending.current=null;requestId.current++;};
 },[token,refresh]);
 function change<K extends keyof CalendarEventInput>(key:K,value:CalendarEventInput[K]){
  setForm(old=>({...old,[key]:value}));
 }
 function startNew(){
  setForm({...empty(),recipientIds:active.map(p=>p.actor_id)});
  setEditing(null);setDraftOpen(true);setError('');setNotice('');
 }
 function edit(event:CalendarEvent){
  const {id,version,updatedAt,dateSort,memoryCount,...content}=event;
  setForm({...content,recipientIds:event.recipientIds||[]});
  setExpanded(event.id);setEditing(event);setDraftOpen(true);setError('');setNotice('');
 }
 useEffect(()=>{
  if(!draftOpen||!editing)return;
  const frame=requestAnimationFrame(()=>editFormRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'}));
  return()=>cancelAnimationFrame(frame);
 },[draftOpen,editing?.id]);
 async function save(event:FormEvent){
  event.preventDefault();if(busy)return;
  if(!form.recipientIds.length){setError('Selecciona al menos un músico.');return;}
  setBusy(true);setError('');setNotice('');
  try{
   if(editing)await adminUpdateCalendarEvent(token,editing.id,{...form,version:editing.version});
   else await adminCreateCalendarEvent(token,form);
   setNotice(editing?'Fecha y destinatarios actualizados.':'Fecha creada para los músicos seleccionados.');
   setDraftOpen(false);setEditing(null);await refresh();
  }catch(e){if(isAdminUnauthorized(e))onExpired();setError(e instanceof Error?e.message:'No se pudo guardar.');}
  finally{setBusy(false);}
 }
 async function remove(event:CalendarEvent){
  if(busy||!window.confirm('¿Eliminar definitivamente "'+event.title+'"? Se quitará del Calendario de los músicos.'))return;
  setBusy(true);setError('');setNotice('');
  try{
   await adminDeleteCalendarEvent(token,event.id,event.version);
   setNotice('Fecha eliminada.');setDraftOpen(false);setEditing(null);await refresh();
  }catch(e){if(isAdminUnauthorized(e))onExpired();setError(e instanceof Error?e.message:'No se pudo borrar.');}
  finally{setBusy(false);}
 }
 const editor=<form ref={editFormRef} className="a-cal-form hn-cal-inline-editor" onSubmit={e=>void save(e)}>
   <h3>{editing?'Editar fecha':'Nueva fecha'}</h3>
   <div className="a-cal-fields">
    {fields.map(([key,label])=><label key={key} className="a-cal-field">
     <span>{label}</span><input type="text" value={String(form[key]??'')}
      required={key==='title'} autoComplete="off"
      onChange={e=>setForm(old=>({...old,[key]:e.target.value}))}/></label>)}
    <label className="a-cal-field a-cal-full"><span>Detalles</span>
     <textarea rows={3} value={form.details} onChange={e=>change('details',e.target.value)}/></label>
    <label className="a-cal-field a-cal-full"><span>Notas</span>
     <textarea rows={3} value={form.notes} onChange={e=>change('notes',e.target.value)}/></label>
   </div>
   <fieldset className="a-cal-recipients">
    <legend>Quién recibe esta fecha · {form.recipientIds.length} músico(s)</legend>
    <div className="a-cal-actions">
     <button type="button" onClick={()=>change('recipientIds',active.map(p=>p.actor_id))}>Todos</button>
     <button type="button" onClick={()=>change('recipientIds',[])}>Ninguno</button>
    </div>
    <div className="a-cal-recipients-grid">
     {active.map(p=><label key={p.actor_id} className="a-cal-person">
      <input type="checkbox" checked={form.recipientIds.includes(p.actor_id)}
       onChange={e=>change('recipientIds',e.target.checked?
        [...form.recipientIds,p.actor_id]:form.recipientIds.filter(id=>id!==p.actor_id))}/>
      <span>{p.display_name}</span>
     </label>)}
    </div>
    {!active.length&&<p>No hay músicos activos.</p>}
   </fieldset>
   <div className="a-cal-actions">
    <button type="submit" disabled={busy||!active.length}>{busy?'Guardando…':editing?'Guardar cambios':'Añadir al calendario'}</button>
    <button type="button" disabled={busy} onClick={()=>{setDraftOpen(false);setEditing(null);setError('');}}>Cancelar</button>
   </div>
  </form>;
 return <section className="a-panel a-calendar hn-calendar" aria-label="Calendario del Administrador">
  <div className="a-cal-toolbar">
   <div><h2>Calendario</h2></div>
   <div className="a-cal-actions"><button type="button" onClick={startNew} disabled={busy}>+ Nueva fecha</button><AdminBulkAssignment token={token} members={members} disabled={busy||draftOpen} onBusy={setBusy} onDone={refresh} onExpired={onExpired}/></div>
  </div>
  {notice&&<p className="a-cal-notice" role="status">{notice}</p>}
  {error&&<p className="a-admin-error" role="alert">{error}</p>}
  {draftOpen&&!editing&&editor}
  <div className="a-cal-list" aria-label="Todas las fechas">
   {loading?<p>Cargando fechas…</p>:!events.length?<p>No hay eventos en Calendario V2.</p>:
    events.map(item=>{const past=calendarEventCompleted(item);return <article key={item.id} className={'a-cal-event hn-cal-event'+(past?' a-cal-completed':'')+(editing?.id===item.id?' is-editing':'')+(editing&&editing.id!==item.id?' is-muted':'')}>
     <button type="button" className="a-cal-summary hn-cal-event-head"
      aria-expanded={expanded===item.id} onClick={()=>setExpanded(v=>v===item.id?null:item.id)}>
      <span className="a-cal-summary-main"><small>{calendarDate(item.date)}</small><strong>{item.title}</strong>
       <small>{item.venue||item.city||'Lugar por definir'} · {item.recipientIds?.length||0} músico(s)</small>
       {past?<span className="hn-cal-stamp a-cal-stamp">EVENTO REALIZADO</span>:null}
      </span>
      <b aria-hidden="true">{expanded===item.id?'−':'+'}</b>
     </button>
     {expanded===item.id&&<div className="a-cal-event-body hn-cal-details">
      <p>{[item.callTime&&'Llamada: '+item.callTime,item.soundcheckTime&&'Sonido: '+item.soundcheckTime,
       item.showTime&&'Show: '+item.showTime].filter(Boolean).join(' · ')}</p>
      {item.wardrobe&&<p>Vestuario: {item.wardrobe}</p>}
      {item.statusText&&<p>Estado: {item.statusText}</p>}
      <div className="a-cal-actions"><button type="button" onClick={()=>edit(item)}>Editar</button>
       <button type="button" className="a-cal-danger" onClick={()=>void remove(item)}>Borrar fecha</button></div>
      {draftOpen&&editing?.id===item.id&&editor}
      <Suspense fallback={<p role="status">Abriendo fotografías del evento…</p>}><AdminCalendarMemories token={token} eventId={item.id} title={item.title} revision={revision}/></Suspense>
     </div>}
    </article>})}
  </div>
 </section>;
}
