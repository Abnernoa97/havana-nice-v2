import {useEffect,useRef,useState} from 'react';
import type {AdminMember,AdminMemberHistory,AdminMemberHistoryQuery,AdminDeletionPreview} from '../../services/admin-api';

// Render-only musician directory. Authentication, deletion, D1/R2 calls, realtime
// socket and refresh handlers are owned exclusively by AdminChatAccess.
type Props={
 members:AdminMember[];
 loaded:boolean;
 expanded:string;
 history:Record<string,AdminMemberHistory>;
 historyLoading:string;
 activityRevision:number;
 historyErrors:Record<string,string>;
 impact:Record<string,AdminDeletionPreview>;
 impactLoading:string;
 impactErrors:Record<string,string>;
 removing:string;
 busy:boolean;
 releaseBusy:string;
 onToggleMember:(person:AdminMember)=>void|Promise<void>;
 onLoadHistory:(person:AdminMember,query:AdminMemberHistoryQuery)=>void|Promise<void>;
 onRemoveMember:(person:AdminMember)=>void|Promise<void>;
 onReleaseInstallation:(person:AdminMember)=>void|Promise<void>;
 onInspectMemberData:(person:AdminMember)=>void|Promise<void>;
};

function MemberImpactSummary({name,preview}:{name:string;preview:AdminDeletionPreview}){
 const {counts}=preview;
 return <div className="a-member-impact-summary" role="status">
   <strong>Datos asociados a {name}</strong>
   <dl>
     <div><dt>Credenciales de acceso</dt><dd>{counts.sessions}</dd></div>
     <div><dt>Mensajes</dt><dd>{counts.messages}</dd></div>
     <div><dt>Reacciones</dt><dd>{counts.reactions}</dd></div>
     <div><dt>Lecturas</dt><dd>{counts.receipts}</dd></div>
     <div><dt>Historial</dt><dd>{counts.historyEvents}</dd></div>
     <div><dt>Archivos de Chat en R2</dt><dd>{counts.chatMedia}</dd></div>
     <div><dt>Fotos y vídeos de Familia en R2</dt><dd>{counts.familyMedia}</dd></div>
     <div><dt>Subidas pendientes de Familia</dt><dd>{counts.pendingUploads}</dd></div>
     <div><dt>Fechas asignadas en Calendario</dt><dd>{counts.calendarAssignments}</dd></div>
   </dl>
   <small>Las credenciales registradas no equivalen a teléfonos conectados en este momento. Las reacciones incluyen las vinculadas al músico o a sus mensajes.</small>
 </div>;
}



function groupedDays(events:AdminMemberHistory['events']){
 const days=new Map<string,AdminMemberHistory['events']>();
 for(const event of events){
  const day=new Date(event.occurred_at).toLocaleDateString('es-MX',{
   weekday:'long',day:'numeric',month:'long',year:'numeric'
  });
  days.set(day,[...(days.get(day)||[]),event]);
 }
 return [...days.entries()];
}
const modules:Record<string,string>={
 home:'Inicio',chat:'Chat',calendar:'Calendario',repertoire:'Repertorio',
 family:'Familia',audio:'Audio',notices:'Notificaciones',musicians:'Músicos',book:'BOOK 3D',profile:'Mi perfil','profile.activity':'Mi actividad'
};
function actionLabel(item:AdminMemberHistory['events'][number]):string{
 if(item.event_type==='module.open'){
  const detail=item.detail||'';
  if(detail.startsWith('calendar.event:'))return 'Consultó evento: '+detail.slice(15);
  if(detail.startsWith('story.view:'))return 'Vio estado de '+detail.slice(11);
  if(detail.startsWith('family.album:'))return 'Abrió álbum de '+detail.slice(13);
  return 'Abrió '+(modules[detail]||detail||'una sección');
 }
 if(item.event_type==='audio.play')return 'Inició reproducción: '+(item.detail||'audio');
 if(item.event_type==='audio.listen'){
  const seconds=Math.max(0,Math.floor(item.seconds||0));
  return 'Reprodujo '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+' · '+(item.detail||'audio');
 }
 if(item.event_type==='chat.read')return 'Confirmó lectura hasta el mensaje '+(item.detail||'registrado');
 if(item.event_type==='login')return 'Inició sesión';
 if(item.event_type==='connect')return 'Conectó al Chat';
 return 'Desconectó del Chat';
}

function ActivityIcon({item}:{item:AdminMemberHistory['events'][number]}){
 const detail=item.detail||'';
 const key=item.event_type==='audio.play'||item.event_type==='audio.listen'?'audio':item.event_type!=='module.open'?(item.event_type==='login'?'login':'chat'):
 detail.startsWith('calendar.event:')?'calendar':detail.startsWith('story.view:')?'story':detail.startsWith('family.album:')?'family':detail;
 const shapes:Record<string,string>={
 home:'M3 10l9-7 9 7v10h-6v-7H9v7H3z',
 calendar:'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2 M14 14h2 M8 17h2',
 chat:'M21 11a8 8 0 0 1-8 8H5l2-4a8 8 0 1 1 14-4z M8 11h8',
 story:'M12 3a9 9 0 1 0 9 9 M12 7v10 M7 12h10 M17 3v6 M14 6h6',
 family:'M3 5h18v14H3z M3 16l5-5 4 4 4-5 5 6 M8 8h.1',
 notices:'M3 5h18v14H3z M3 6l9 7 9-7',
 audio:'M9 18V5l11-2v13 M9 18a3 2 0 1 1-6 0 3 2 0 0 1 6 0 M20 16a3 2 0 1 1-6 0 3 2 0 0 1 6 0',
 book:'M12 6c-3-3-7-3-10-2v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-7-1-10 2z M12 6v15',
 profile:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21v-2a8 6 0 0 1 16 0v2',
 login:'M13 4h7v16h-7 M3 12h12 M10 7l5 5-5 5'
 };
 const path=shapes[key==='repertoire'?'audio':key==='musicians'||key==='profile.activity'?'profile':key]||shapes.profile;
 return <span className="a-activity-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg></span>;
}
function ActivityHistory({person,value,loading,error,load,revision}:{person:AdminMember;value:AdminMemberHistory|undefined;loading:boolean;error:string|undefined;load:Props['onLoadHistory'];revision:number}){
 const [kind,setKind]=useState<NonNullable<AdminMemberHistoryQuery['kind']>>('all');
 const [platform,setPlatform]=useState<NonNullable<AdminMemberHistoryQuery['platform']>>('all');
 const [from,setFrom]=useState(''),[to,setTo]=useState('');
 const [applied,setApplied]=useState<AdminMemberHistoryQuery>({});
 const lastRevision=useRef(revision),latest=useRef({person,load,applied});latest.current={person,load,applied};
 const [newActivity,setNewActivity]=useState(false);
 useEffect(()=>{
  if(loading||lastRevision.current===revision)return;
  if((value?.events.length||0)>60){lastRevision.current=revision;setNewActivity(true);return;}
  const timer=setTimeout(()=>{if(document.hidden||!navigator.onLine)return;lastRevision.current=revision;const x=latest.current;void x.load(x.person,x.applied);},1500);
  return()=>clearTimeout(timer);
 },[revision,loading,value?.events.length]);
 const filters=()=>({kind,platform,...(from?{from:new Date(from+'T00:00:00').getTime()}:{}),
  ...(to?{to:new Date(to+'T00:00:00').setDate(new Date(to+'T00:00:00').getDate()+1)}:{})});
 const apply=()=>{const query=filters();setApplied(query);setNewActivity(false);lastRevision.current=revision;void load(person,query);};
 const format=(date:string|number|null)=>date===null?'Sin registro':new Date(date).toLocaleString('es-MX');
 return <>
  <h3>Actividad registrada</h3>
  <form onSubmit={event=>{event.preventDefault();apply();}} className="a-activity-filters">
   <label>Acción<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>
    <option value="all">Todas</option><option value="access">Accesos y conexión</option><option value="module">Secciones</option><option value="audio">Reproducciones</option><option value="chat">Lecturas de Chat</option>
   </select></label>
   <label>Dispositivo<select value={platform} onChange={e=>setPlatform(e.target.value as typeof platform)}>
    <option value="all">Todos</option><option value="android">Android nativo</option><option value="iphone">iPhone PWA</option>
   </select></label>
   <label>Desde<input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
   <label>Hasta<input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label>
   <button type="submit" disabled={loading}>Actualizar</button>
  </form>
  {newActivity&&<button type="button" disabled={loading} onClick={apply}>Nueva actividad disponible · actualizar</button>}
  {loading&&<p role="status">Consultando Cloudflare…</p>}
  {error&&<p className="a-admin-error" role="alert">{error}</p>}
  {value&&<>
   <p className="a-member-count">Inicios de sesión registrados (total): <strong>{value.entries}</strong></p>
   {value.summary&&<dl className="a-activity-summary">
    <dt>Última lectura registrada del Chat</dt><dd>{format(value.summary.lastChatRead?.at??null)}</dd>
    <dt>Último mensaje enviado</dt><dd>{format(value.summary.lastChatSend)}</dd>
    <dt>Última notificación leída</dt><dd>{format(value.summary.lastNoticeRead)}</dd>
   </dl>}
   {value.events.length===0?<p>Sin actividad registrada para esta consulta.</p>:
    <div className="a-member-events">{groupedDays(value.events).map(([day,events])=>
     <section key={day} className="a-member-day"><h4>{day}</h4>
      {events.map((event,index)=><div className="a-member-event" key={event.event_id||event.occurred_at+'-'+index}>
       <ActivityIcon item={event}/>
       <div className="a-activity-copy"><strong>{actionLabel(event)}</strong>
        <span>{event.platform||'Dispositivo no registrado'}{event.operating_system?' · '+event.operating_system:''}</span>
        {event.device_name&&<span>{event.device_name}{event.device_model&&event.device_model!=='K'?' · '+event.device_model:''}</span>}
       </div><time dateTime={new Date(event.occurred_at).toISOString()}>{new Date(event.occurred_at).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'})}</time>
      </div>)}
     </section>)}</div>}
   {value.nextCursor&&!error&&<button className="a-activity-more" type="button" disabled={loading} onClick={()=>void load(person,{...applied,cursor:value.nextCursor!})}>Cargar actividad anterior</button>}
   
  </>}
 </>;
}

export default function AdminMemberDirectory({
 members,loaded,expanded,history,historyLoading,historyErrors,activityRevision,impact,impactLoading,
 impactErrors,removing,busy,releaseBusy,onToggleMember,onLoadHistory,onRemoveMember,
 onReleaseInstallation,onInspectMemberData,
}:Props){
 return (
   <section className="a-panel a-member-list">
     <div className="a-member-heading">
       <h2>Músicos autorizados</h2><span>{loaded?members.filter(person=>person.active===1).length:'—'}</span>
     </div>
     {!loaded?<p className="a-detail">Cargando integrantes…</p>:
       members.length===0?<p className="a-detail">Todavía no hay miembros registrados. Añade el primero arriba.</p>:
       <div className="a-member-rows">{members.map(person=><div className="a-member-group" key={person.actor_id}>
         <div className="a-member-row">
           <button type="button" className="a-member-expand" aria-expanded={expanded===person.actor_id}
             onClick={()=>void onToggleMember(person)}>
             <span className="a-member-avatar" aria-hidden="true">{person.display_name.charAt(0).toUpperCase()}</span>
             <span className="a-member-identity"><strong>{person.display_name}</strong><small>{person.active===1?'Autorizado':'Inactivo'}</small></span>
             <span className="a-member-chevron" aria-hidden="true">{expanded===person.actor_id?'⌃':'⌄'}</span>
           </button>
           <span className={person.active===1?'a-member-status on':'a-member-status'}>{person.active===1?'Activo':'Inactivo'}</span>
           <button type="button" className="a-member-delete" onClick={()=>void onRemoveMember(person)}
             disabled={!!removing||busy} title={'Eliminar definitivamente a '+person.display_name}
             aria-label={'Eliminar definitivamente a '+person.display_name}>
             <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
               <path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v7m4-7v7"/>
             </svg>
           </button>
         </div>
         {expanded===person.actor_id&&<div className="a-member-history">
           <ActivityHistory key={person.actor_id} person={person} value={history[person.actor_id]}
            loading={historyLoading===person.actor_id} error={historyErrors[person.actor_id]} load={onLoadHistory} revision={activityRevision}/>
           <div className="a-member-impact">
               <div className="a-member-installation">
                 <strong>{person.installation_bound===1?'Teléfono vinculado':'Sin teléfono vinculado'}</strong>
                 <small>{person.installation_bound===1?
                   'Permite cambiar de teléfono sin borrar sus datos.':
                   'Puede iniciar sesión desde un teléfono nuevo.'}</small>
                 {person.installation_bound===1&&<button type="button"
                   disabled={!!releaseBusy||!!removing} onClick={()=>void onReleaseInstallation(person)}>
                   {releaseBusy===person.actor_id?'Desvinculando…':'Cambiar de teléfono'}
                 </button>}
               </div>

             <button type="button" onClick={()=>void onInspectMemberData(person)}
               disabled={impactLoading===person.actor_id||!!removing}
               aria-label={'Consultar datos asociados a '+person.display_name}>
               {impactLoading===person.actor_id?'Consultando Cloudflare…':'Ver datos asociados'}
             </button>
             {impactErrors[person.actor_id]&&<p className="a-admin-error" role="alert">{impactErrors[person.actor_id]}</p>}
             {impact[person.actor_id]&&<MemberImpactSummary
               name={person.display_name} preview={impact[person.actor_id]!}/>}
           </div>
         </div>}
       </div>)}</div>}
   </section>
 );
}
