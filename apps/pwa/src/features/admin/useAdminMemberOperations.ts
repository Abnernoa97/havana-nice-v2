// Admin member operations only. Authentication, connection, navigation and
// shared form feedback remain with the persistent Admin controller.
import {useCallback,useRef,useState,type Dispatch,type SetStateAction,type FormEvent} from 'react';
import {adminMembers,adminCreateMember,adminMemberHistory,adminDeletionPreview,adminRemoveMember,adminRetryMemberMediaCleanup,adminDuplicateLogins,adminReviewDuplicateLogin,adminReleaseInstallation,
 type AdminSession,type AdminMember,type AdminMemberHistory,type AdminMemberHistoryQuery,type AdminDeletionPreview,type AdminDuplicateLoginAlert,isAdminUnauthorized} from '../../services/admin-api';

type Options={
 session:AdminSession|null;name:string;busy:boolean;
 setName:Dispatch<SetStateAction<string>>;setBusy:Dispatch<SetStateAction<boolean>>;
 setSession:Dispatch<SetStateAction<AdminSession|null>>;
 setError:Dispatch<SetStateAction<string>>;setNotice:Dispatch<SetStateAction<string>>;
};
export function useAdminMemberOperations({session,name,busy,setName,setBusy,setSession,setError,setNotice}:Options){
 const [members,setMembers]=useState<AdminMember[]>([]);
 const rosterRequest=useRef(0); // latest D1 roster fetch wins, not the slowest response
 const [loaded,setLoaded]=useState(false);
 const [expanded,setExpanded]=useState('');
 const [history,setHistory]=useState<Record<string,AdminMemberHistory>>({});
 const historyRequest=useRef(0);
 const currentToken=useRef(session?.token);currentToken.current=session?.token;
 const [historyLoading,setHistoryLoading]=useState('');
 const [historyErrors,setHistoryErrors]=useState<Record<string,string>>({});
 const [impact,setImpact]=useState<Record<string,AdminDeletionPreview>>({});
 const [impactLoading,setImpactLoading]=useState('');
 const [impactErrors,setImpactErrors]=useState<Record<string,string>>({});
 const [removing,setRemoving]=useState('');
 const [cleanupRetry,setCleanupRetry]=useState<{actorId:string;name:string;pending:number}|null>(null);
 const [cleanupBusy,setCleanupBusy]=useState(false);
 const [duplicateAlerts,setDuplicateAlerts]=useState<AdminDuplicateLoginAlert[]>([]);
 const [duplicateBusy,setDuplicateBusy]=useState('');
 const [releaseBusy,setReleaseBusy]=useState('');

 const refreshDuplicateAlerts=useCallback(async(token:string)=>{
   try{
     const data=await adminDuplicateLogins(token);
     setDuplicateAlerts(data.alerts);
   }catch(reason){
     if(isAdminUnauthorized(reason)){setSession(null);setError('Tu sesión de Administrador expiró.');}
     else if(reason instanceof Error && 'status' in reason && reason.status===404) {
       // Backend and Pages are deployed separately. A staged UI update must
       // not disturb the already-authorized Administrator session.
       setDuplicateAlerts([]);
     }else setError('No se pudieron actualizar las alertas de acceso.');
   }
 },[]);
 const refreshMembers=useCallback(async(token:string)=>{
   // WebSocket, foreground and manual refresh can overlap. Discard stale responses.
   const request=++rosterRequest.current;
   try{
     const data=await adminMembers(token);
     if(request!==rosterRequest.current)return;
     setMembers(data.members);setLoaded(true);
   }catch(e){
     if(request!==rosterRequest.current)return;
     if(isAdminUnauthorized(e)){rosterRequest.current++;setSession(null);setError('Tu sesión de Administrador expiró.');return;}
     setError('No se pudo actualizar la lista. Comprueba tu conexión; conservamos la sesión y los datos cargados.');
   }
 },[]);

 async function loadHistory(person:AdminMember,query:AdminMemberHistoryQuery={}){
   if(!session)return;
   const id=person.actor_id,request=++historyRequest.current,token=session.token;
   const current=()=>historyRequest.current===request&&currentToken.current===token;
   setHistoryLoading(id);
   setHistoryErrors(previous=>({...previous,[id]:''}));
   try{
     const value=await adminMemberHistory(token,id,query);
     if(!current())return;
     setHistory(previous=>{
      if(!query.cursor||!previous[id])return {...previous,[id]:value};
      const old=previous[id],known=new Set(old.events.map(event=>event.event_id).filter(Boolean));
      return {...previous,[id]:{...old,...value,...(value.summary?{summary:value.summary}:{}),
       events:[...old.events,...value.events.filter(event=>!event.event_id||!known.has(event.event_id))]}};
     });
   }catch(reason){
     if(!current())return;
     if(isAdminUnauthorized(reason)){setSession(null);setError('Tu sesión de Administrador expiró.');return;}
     setHistoryErrors(previous=>({...previous,[id]:'No se pudo consultar el historial en Cloudflare. Conservamos la última consulta; reintenta.'}));
   }finally{if(current())setHistoryLoading('');}
 }
 async function toggleMember(person:AdminMember){
   if(expanded===person.actor_id){historyRequest.current++;setHistoryLoading('');setExpanded('');return;}
   setExpanded(person.actor_id);
   setHistory(previous=>{const next={...previous};delete next[person.actor_id];return next;});
   await loadHistory(person);
 }
 // A separate, strictly read-only audit: no trash action and no mutation.
 // The Administrator can inspect real D1 counts without taking any risk.
 async function inspectMemberData(person:AdminMember){
   if(!session||impactLoading)return;
   setImpactLoading(person.actor_id);
   setImpact(previous=>{const next={...previous};delete next[person.actor_id];return next;});
   setImpactErrors(previous=>{const next={...previous};delete next[person.actor_id];return next;});
   try{
     const value=await adminDeletionPreview(session.token,person.actor_id);
     if(value.displayName!==person.display_name)throw new Error('El nombre cambió. Actualiza la lista.');
     setImpact(previous=>({...previous,[person.actor_id]:value}));
   }catch(reason){
     setImpactErrors(previous=>({...previous,[person.actor_id]:isAdminUnauthorized(reason)
       ?'La sesión expiró; vuelve a iniciar sesión.'
       :'No se pudieron consultar los datos en Cloudflare. Vuelve a intentar.'}));
     if(isAdminUnauthorized(reason))setSession(null);
   }finally{setImpactLoading(current=>current===person.actor_id?'':current);}
 }
 async function removeMember(person:AdminMember){
   if(!session||removing||busy)return;
   setRemoving(person.actor_id);setError('');setNotice('');
   try{
     // Read the authoritative D1 impact BEFORE asking for irrevocable removal.
     // Fail closed: no preview, no deletion.
     const preview=await adminDeletionPreview(session.token,person.actor_id);
     if(preview.displayName!==person.display_name)throw new Error('El nombre cambió. Actualiza la lista antes de eliminar.');
     if(!preview.canDelete)
       throw new Error('No se permite eliminar este músico en este momento.');
     const counts=preview.counts;
     const approved=window.confirm(
       '¿Eliminar DEFINITIVAMENTE a '+person.display_name+'?\n\n'+
       'Se eliminarán de Cloudflare:\n'+
       '· Sesiones: '+counts.sessions+'\n'+
       '· Mensajes propios: '+counts.messages+'\n'+
       '· Reacciones: '+counts.reactions+'\n'+
       '· Lecturas: '+counts.receipts+'\n'+
       '· Eventos de historial: '+counts.historyEvents+'\n'+
       '· Archivos de Chat (R2): '+counts.chatMedia+'\n'+
       '· Archivos de Familia (R2): '+counts.familyMedia+'\n'+
       '· Subidas pendientes: '+counts.pendingUploads+'\n'+
       '· Fechas asignadas: '+counts.calendarAssignments+'\n'+
       '\n'+
       'Se cerrarán sus conexiones activas. Esta acción NO se puede deshacer.'
     );
     if(!approved)return;
     const result=await adminRemoveMember(session.token,person.actor_id,person.display_name);
     // Confirmed D1 deletion outranks any already-running roster GET.
     rosterRequest.current++;
     setMembers(previous=>previous.filter(item=>item.actor_id!==person.actor_id));
     setHistory(previous=>{const next={...previous};delete next[person.actor_id];return next;});
     setImpact(previous=>{const next={...previous};delete next[person.actor_id];return next;});
     if(expanded===person.actor_id)setExpanded('');
     await refreshMembers(session.token);
     if(result.cleanupPending===null){
       setNotice('Miembro eliminado: '+person.display_name+'. No se pudo verificar la limpieza de R2.');
       setCleanupRetry({actorId:person.actor_id,name:person.display_name,pending:1});
     }else if(result.cleanupPending>0){
       setNotice('Miembro eliminado: '+person.display_name+'. Limpieza pendiente de '+result.cleanupPending+' archivos en R2.');
       setCleanupRetry({actorId:person.actor_id,name:person.display_name,pending:result.cleanupPending});
     }else{
       setCleanupRetry(null);
       setNotice('Miembro eliminado definitivamente: '+person.display_name+'. Archivos R2 limpiados.');
     }
   }catch(e){setError(e instanceof Error?e.message:'No se pudo eliminar el miembro');}
   finally{setRemoving('');}
 }
 async function retryMediaCleanup(){
   if(!session||!cleanupRetry||cleanupBusy)return;
   setCleanupBusy(true);setError('');
   try{
     const result=await adminRetryMemberMediaCleanup(session.token,cleanupRetry.actorId);
     if(result.pending===0){
       setNotice('Limpieza R2 finalizada para '+cleanupRetry.name+'.');
       setCleanupRetry(null);
     }else if(result.pending!==null){
       setCleanupRetry({...cleanupRetry,pending:result.pending});
       setNotice('Quedan '+result.pending+' archivos pendientes de limpiar en R2.');
     }else{
       setError('Almacenamiento R2 temporalmente no disponible. La limpieza permanece registrada para reintentar.');
     }
   }catch(e){setError(e instanceof Error?e.message:'No se pudo reintentar la limpieza R2');}
   finally{setCleanupBusy(false);}
 }
 async function reviewDuplicateAlert(id:string){
   if(!session||duplicateBusy)return;
   setDuplicateBusy(id);
   try{
     await adminReviewDuplicateLogin(session.token,id);
     setDuplicateAlerts(previous=>previous.map(a=>a.id===id?{...a,reviewed_at:Date.now()}:a));
   }catch(reason){setError(reason instanceof Error?reason.message:'No se pudo marcar la alerta');}
   finally{setDuplicateBusy('');}
 }
 async function releaseInstallation(person:AdminMember){
   if(!session||releaseBusy||person.installation_bound!==1)return;
   if(!window.confirm(
     '¿Liberar el dispositivo vinculado a '+person.display_name+'?\n\n'+
     'Se cerrarán sus sesiones actuales. El primer dispositivo que vuelva a entrar con este nombre podrá vincularse. '+
     'No se borrarán sus mensajes, reacciones ni historial.'
   ))return;
   setReleaseBusy(person.actor_id);setError('');setNotice('');
   try{
     const result=await adminReleaseInstallation(session.token,person.actor_id,person.display_name);
     rosterRequest.current++;
     setMembers(previous=>previous.map(m=>m.actor_id===person.actor_id?{...m,installation_bound:0,session_count:0}:m));
     setNotice('Dispositivo de '+person.display_name+' liberado. Credenciales cerradas: '+result.revokedSessions+'.');
     void refreshMembers(session.token);
   }catch(reason){setError(reason instanceof Error?reason.message:'No se pudo liberar el dispositivo');}
   finally{setReleaseBusy('');}
 }
 async function addMember(event:FormEvent){
   event.preventDefault();if(!session||busy||!name.trim())return;
   setBusy(true);setError('');setNotice('');
   try{
     const result=await adminCreateMember(session.token,name.trim());
     rosterRequest.current++;
     // Confirmed by D1: keep the new member visible if a follow-up GET fails.
     setMembers(previous=>previous.some(item=>item.actor_id===result.member.actor_id)
       ?previous:[...previous,result.member].sort((a,b)=>a.display_name.localeCompare(b.display_name,'es')));
     setLoaded(true);
     setName('');
     setNotice('Nombre autorizado: '+result.member.display_name);
     await refreshMembers(session.token);
   }catch(e){setError(e instanceof Error?e.message:'No se pudo añadir el miembro');}
   finally{setBusy(false);}
 }

 function resetMemberData(){
   setMembers([]);setLoaded(false);
   historyRequest.current++;setHistoryLoading('');
   setExpanded('');setHistory({});setHistoryErrors({});setImpact({});setImpactErrors({});setDuplicateAlerts([]);setCleanupRetry(null);
 }
 return {members,loaded,expanded,history,historyLoading,historyErrors,impact,impactLoading,impactErrors,
   removing,cleanupRetry,cleanupBusy,duplicateAlerts,duplicateBusy,releaseBusy,rosterRequest,
   refreshMembers,refreshDuplicateAlerts,toggleMember,loadHistory,inspectMemberData,removeMember,retryMediaCleanup,
   reviewDuplicateAlert,releaseInstallation,addMember,resetMemberData};
}
