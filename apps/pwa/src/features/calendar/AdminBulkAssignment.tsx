import {useEffect,useRef,useState} from 'react';
import {adminAssignCalendarBatch,isAdminUnauthorized,type AdminMember} from '../../services/admin-api';
import './admin-bulk-assignment.css';
export default function AdminBulkAssignment({token,members,disabled,onBusy,onDone,onExpired}:{token:string;members:AdminMember[];disabled:boolean;onBusy:(busy:boolean)=>void;onDone:()=>void|Promise<void>;onExpired:()=>void}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<string[]>([]);
 const [running,setRunning]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState('');
 const live=useRef(true),stop=useRef(false),lock=useRef(false);
 useEffect(()=>{live.current=true;return()=>{live.current=false;stop.current=true;};},[]);
 const active=members.filter(p=>p.active===1);
 const begin=async()=>{
  if(lock.current||disabled||!selected.length)return;
  const ids=selected.filter(id=>active.some(p=>p.actor_id===id));
  if(ids.length!==selected.length){setError('Actualiza la selección de integrantes activos.');return;}
  if(!window.confirm('¿Asignar todas las fechas existentes y su repertorio por evento a '+ids.length+' integrante(s)? Se conservarán los accesos anteriores.'))return;
  lock.current=true;stop.current=false;setRunning(true);onBusy(true);setError('');setProgress('Preparando asignación…');
  let cursor:string|undefined,until:string|undefined,processed=0,added=0;
  try{
   do{
    if(stop.current||!live.current)break;
    const result=await adminAssignCalendarBatch(token,ids,cursor,until);
    processed+=result.processed;added+=result.added;
    if(!live.current)return;
    setProgress(processed+' fechas revisadas · '+added+' accesos añadidos');
    if(result.nextCursor&&result.nextCursor===cursor)throw Error('No avanzó la asignación.');
    until=result.until;cursor=result.nextCursor??undefined;
   }while(cursor);
   if(live.current){setProgress((stop.current&&cursor?'Pausado. Puedes repetir sin duplicar.':'Asignación completada.')+' '+processed+' fechas revisadas · '+added+' accesos añadidos.');await onDone();}
  }catch(e){if(live.current){if(isAdminUnauthorized(e))onExpired();setError((e instanceof Error?e.message:'No se completó la asignación.')+' '+processed+' fechas revisadas. Puedes repetir sin duplicar.');}}
  finally{lock.current=false;if(live.current){setRunning(false);onBusy(false);}}
 };
 return <div className="a-cal-bulk">
  <button type="button" disabled={disabled&&!running} aria-expanded={open} onClick={()=>{if(!running)setOpen(v=>!v);}}>{open?'Cerrar asignación':'Asignar todas las fechas'}</button>
  {open&&<div className="a-cal-bulk-panel">
   <strong>Calendario y Repertorio por evento</strong>
   <div className="a-cal-actions"><button type="button" disabled={running} onClick={()=>setSelected(active.map(p=>p.actor_id))}>Todos</button><button type="button" disabled={running} onClick={()=>setSelected([])}>Ninguno</button></div>
   <div className="a-cal-recipients-grid">{active.map(p=><label key={p.actor_id} className="a-cal-person"><input type="checkbox" disabled={running} checked={selected.includes(p.actor_id)} onChange={e=>setSelected(old=>e.target.checked?[...old,p.actor_id]:old.filter(id=>id!==p.actor_id))}/><span>{p.display_name}</span></label>)}</div>
   <button type="button" disabled={running||disabled||!selected.length} onClick={()=>void begin()}>Asignar a {selected.length} integrante(s)</button>
   {running&&<button type="button" onClick={()=>{stop.current=true;}}>Detener después del lote</button>}
   {progress&&<p role="status">{progress}</p>}{error&&<p role="alert">{error}</p>}
  </div>}
 </div>;
}
