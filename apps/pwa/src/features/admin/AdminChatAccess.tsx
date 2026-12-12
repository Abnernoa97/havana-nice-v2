import {lazy,Suspense,useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
// Keep the authenticated Admin controller alive while feature panes are
// loaded independently on demand. Access/session state is never restarted.
const AdminChatGeneral=lazy(()=>import('../chat/AdminChatGeneral'));
const AdminCalendar=lazy(()=>import('../calendar/AdminCalendar'));
const AdminRepertoire=lazy(()=>import('../repertoire/AdminRepertoire'));
const AdminFamily=lazy(()=>import('../family/AdminFamily'));
const AdminStorageSummary=lazy(()=>import('./AdminStorageSummary'));
const AdminAudio=lazy(()=>import('../audio/AdminAudio'));
const AdminAnnouncements=lazy(()=>import('../notices/AdminAnnouncements'));
import AdminMemberDirectory from './AdminMemberDirectory';
import {useAdminHeartbeat} from './useAdminHeartbeat';
import {useAdminRealtime} from './useAdminRealtime';
import {useAdminMemberOperations} from './useAdminMemberOperations';
import {restoreAdminDevice,pairAdminDevice,unlinkAdminDevice,isAdminDevicePaired}
 from '../../services/admin-trusted-device';
import {adminAvailability,adminLogin,adminLogout,adminVerify,
 type AdminSession,type AdminChatStreamEvent,isAdminUnauthorized} from '../../services/admin-api';

type Section='access'|'chat'|'repertoire'|'calendar'|'family'|'memory'|'audio'|'notices'|'settings';
type Readiness='loading'|'disabled'|'enabled'|'error';

export default function AdminChatAccess({section,onOpenAccess,onOpenMemory}:{section:Section;onOpenAccess:()=>void;onOpenMemory:()=>void}){
 const [readiness,setReadiness]=useState<Readiness>('loading');
 const [session,setSession]=useState<AdminSession|null>(null);
 const [password,setPassword]=useState('');
 const [devicePhase,setDevicePhase]=useState<'checking'|'paired'|'manual'>('checking');
 const [deviceBusy,setDeviceBusy]=useState(false);
 const [hasLocalDevice,setHasLocalDevice]=useState(false);
 const hadVerifiedSession=useRef(false);
 const explicitLogout=useRef(false);
 const restoringSession=useRef(false);
 const [name,setName]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const {members,loaded,expanded,history,historyLoading,historyErrors,impact,impactLoading,impactErrors,
   removing,cleanupRetry,cleanupBusy,duplicateAlerts,duplicateBusy,releaseBusy,rosterRequest,
   refreshMembers,refreshDuplicateAlerts,toggleMember,loadHistory,inspectMemberData,removeMember,retryMediaCleanup,
   reviewDuplicateAlert,releaseInstallation,addMember,resetMemberData}=
   useAdminMemberOperations({session,name,busy,setName,setBusy,setSession,setError,setNotice});
 const [realtime,setRealtime]=useState<'waiting'|'connected'|'reconnecting'>('waiting');
 const [chatEvent,setChatEvent]=useState<AdminChatStreamEvent|null>(null);
 // A trusted device can silently renew a short-lived Admin session without
 // storing the old bearer or Administrator password on disk.
 useEffect(()=>{
  let active=true;
  void isAdminDevicePaired().then(paired=>{
   if(active)setHasLocalDevice(paired);
   return restoreAdminDevice();
  }).then(next=>{
   if(!active)return;
   if(next){setSession(next);setDevicePhase('paired');setHasLocalDevice(true);setError('');}
   else setDevicePhase('manual');
  }).catch(()=>{if(active)setDevicePhase('manual');});
  return()=>{active=false;};
 },[]);
 // Session tokens expire after eight hours; the authorized device remains.
 // Sign a fresh one-time challenge silently without storing the Admin password.
 useEffect(()=>{
  if(session){hadVerifiedSession.current=true;return;}
  if(explicitLogout.current||!hadVerifiedSession.current||devicePhase!=='paired'||restoringSession.current)return;
  hadVerifiedSession.current=false;
  restoringSession.current=true;
  setDevicePhase('checking');
  void restoreAdminDevice().then(next=>{
   if(explicitLogout.current)return;
   if(next){explicitLogout.current=false;setSession(next);setDevicePhase('paired');setError('');}
   else {setDevicePhase('manual');setError('Este dispositivo requiere autorización inicial.');}
  }).catch(()=>{if(!explicitLogout.current){setDevicePhase('manual');setError('No se pudo renovar el acceso automáticamente.');}})
   .finally(()=>{restoringSession.current=false;});
 },[session,devicePhase]);
 const onChatExpired=useCallback(()=>{rosterRequest.current++;setSession(null);setError('Tu sesión administrativa expiró.');},[]);
 // Prevent frontend updates from interrupting authorized admin sessions.
 // The marker contains no credential; actual tokens stay in React memory only.
 useEffect(()=>{
   document.documentElement.dataset.adminSessionActive=session?'true':'false';
   if(!session)window.dispatchEvent(new Event('havana-admin-session-ended'));
   return()=>{document.documentElement.dataset.adminSessionActive='false';};
 },[session]);


 useAdminHeartbeat(session,setSession);

 useEffect(()=>{
   let active=true;
   void adminAvailability().then(result=>{if(active)setReadiness(result.enabled?'enabled':'disabled');})
     .catch(()=>{if(active)setReadiness('error');});
   return()=>{active=false;};
 },[]);
 useEffect(()=>{
   if(!session)return;
   const expiry=Date.parse(session.expiresAt);
   if(!Number.isFinite(expiry)||expiry<=Date.now()){setSession(null);return;}
   void adminVerify(session.token).then(()=>{
     void refreshMembers(session.token);
     
     void refreshDuplicateAlerts(session.token);
   }).catch(reason=>{
     if(isAdminUnauthorized(reason)){setSession(null);setError('Tu sesión de Administrador expiró.');}
     else setError('No se pudo verificar la conexión. Tu sesión permanece abierta para reintentar.');
   });
 },[session,refreshMembers,refreshDuplicateAlerts]);
 const [activityRevision,setActivityRevision]=useState(0);
 const onActivity=useCallback(()=>setActivityRevision(value=>value+1),[]);
 useAdminRealtime({session,refreshMembers,refreshDuplicateAlerts,setSession,setError,setRealtime,setChatEvent,onActivity});
 async function login(event:FormEvent){
   event.preventDefault();if(busy||!password)return;
   setBusy(true);setError('');
   try{
    const next=await adminLogin(password);setPassword('');explicitLogout.current=false;setSession(next);
    // Existing login remains a one-time recovery path; pairing never bypasses it.
    void pairAdminDevice(next.token).then(ok=>{
      if(ok){setDevicePhase('paired');setHasLocalDevice(true);setNotice('Este dispositivo ya puede entrar sin contraseña.');}
    }).catch(()=>setNotice('Sesión iniciada. La autorización sin contraseña está pendiente.'));
   }
   catch(e){setError(e instanceof Error?e.message:'No se pudo iniciar sesión');}
   finally{setBusy(false);}
 }
 async function logout(){
   if(!session)return;
   const token=session.token;
   rosterRequest.current++; // a late GET must not restore a logged-out roster
   explicitLogout.current=true;hadVerifiedSession.current=false;
   setSession(null);setDevicePhase('manual');resetMemberData();setError('');setNotice('');setName('');
   try{await adminLogout(token);}catch{/* In-memory session is discarded even when offline. */}
 }
 // Keep the Administrator's verified session when changing navigation sections.
 if(section!=='access'&&section!=='chat'&&section!=='calendar'&&section!=='repertoire'&&section!=='family'&&section!=='memory'&&section!=='audio'&&section!=='notices'&&section!=='settings')return null;
 if(readiness==='loading')return <section className="a-panel">Comprobando el acceso administrativo…</section>;
 if(readiness!=='enabled')return <section className="a-panel">
   <h2>Acceso de Administrador</h2>
   <p className="a-detail">{readiness==='disabled'?'Acceso administrativo todavía no configurado.':'No se pudo verificar la conexión al Administrador.'}</p>
 </section>;
 if(!session)return <section className="a-panel a-admin-lock">
   <h2>{devicePhase==='checking'?'Reconociendo tu dispositivo…':'Acceso privado'}</h2>
   <p className="a-detail">{devicePhase==='checking'?
    'Verificando el acceso autorizado de este teléfono…':
    'Autoriza este teléfono una sola vez. Después entrarás automáticamente, sin contraseña.'}</p>
   {devicePhase!=='checking'&&<form className="a-admin-login" onSubmit={login}>
     <label htmlFor="admin-password">Contraseña de Administrador</label>
     <input id="admin-password" type="password" autoComplete="off" value={password}
       onChange={event=>setPassword(event.target.value)} required minLength={8} maxLength={256}/>
     <button type="submit" disabled={busy}>{busy?'Verificando…':'Entrar'}</button>
   </form>}
   {devicePhase==='manual'&&hasLocalDevice&&<button type="button" className="hn-admin-device-retry" disabled={deviceBusy}
    onClick={()=>{setDeviceBusy(true);
     void restoreAdminDevice().then(next=>{
      if(next){setSession(next);setDevicePhase('paired');setError('');}
      else setError('Todavía no has autorizado este dispositivo.');
     }).catch(()=>setError('Este dispositivo necesita una autorización inicial.'))
      .finally(()=>setDeviceBusy(false));
    }}>{deviceBusy?'Verificando…':'Entrar con este dispositivo'}</button>}
   {error&&<p role="alert" className="a-admin-error">{error}</p>}
 </section>;
 if(section==='notices')return <Suspense fallback={<section className="a-panel" role="status">Abriendo Notificaciones…</section>}>
  <AdminAnnouncements token={session.token} members={members} onExpired={onChatExpired}/>
 </Suspense>;
 if(section==='audio')return <Suspense fallback={<section className="a-panel" role="status">Abriendo Audio…</section>}><AdminAudio token={session.token} onExpired={onChatExpired}/></Suspense>;
 if(section==='memory')return <Suspense fallback={<section className="a-panel" role="status">Abriendo memoria…</section>}><AdminStorageSummary token={session.token} onExpired={onChatExpired}/></Suspense>;
 if(section==='calendar')return <Suspense fallback={<section className="a-panel" role="status">Abriendo Calendario…</section>}><AdminCalendar token={session.token} members={members} onExpired={onChatExpired}/></Suspense>;
 if(section==='repertoire')return <Suspense fallback={<section className="a-panel" role="status">Abriendo Repertorio…</section>}><AdminRepertoire token={session.token} members={members} onExpired={onChatExpired}/></Suspense>;
 if(section==='family')return <Suspense fallback={<section className="a-panel" role="status">Abriendo Familia…</section>}><AdminFamily token={session.token} onExpired={onChatExpired}/></Suspense>;
 if(section==='chat')return <Suspense fallback={<section className="a-panel" role="status">Abriendo Chat…</section>}>
  <AdminChatGeneral token={session.token} connected={realtime==='connected'} liveEvent={chatEvent} onExpired={onChatExpired}/>
 </Suspense>;
 if(section==='settings')return <div className="a-access-workspace hn-admin-settings-page">
   <section className="a-panel a-admin-private">
     <div className="a-admin-toolbar">
       <div><h2>Administrador autorizado</h2></div>
       <div className="a-admin-toolbar-actions">
         <button type="button" onClick={()=>void logout()}>Cerrar sesión</button>
       </div>
     </div>
     <div className="a-admin-session-security">
      <span>Acceso sin contraseña: <strong>{devicePhase==='paired'?'Activado en este dispositivo':'Pendiente'}</strong></span>
      <button type="button" disabled={deviceBusy} onClick={()=>{
       setDeviceBusy(true);
       void (async()=>{
        try{
         if(await isAdminDevicePaired()){
          await unlinkAdminDevice(session.token);setDevicePhase('manual');setHasLocalDevice(false);
          setNotice('Este dispositivo ya no tendrá entrada automática.');
         }else{
          const ok=await pairAdminDevice(session.token);
          if(ok){setDevicePhase('paired');setHasLocalDevice(true);setNotice('Acceso sin contraseña activado.');}
         }
        }catch(e){setError(e instanceof Error?e.message:'No se pudo actualizar este dispositivo.');}
        finally{setDeviceBusy(false);}
       })();
      }}>{deviceBusy?'Verificando…':devicePhase==='paired'?'Desactivar entrada automática':'Activar entrada automática'}</button>
     </div>
   </section>
   <section className="a-panel hn-admin-settings-links">
    <h2>Administración</h2>
    <button type="button" onClick={onOpenAccess}><span>Acceso a músicos</span><span aria-hidden="true">›</span></button>
    <button type="button" onClick={onOpenMemory}><span>Resumen de memoria</span><span aria-hidden="true">›</span></button>
   </section>
   {notice&&<p className="a-member-notice" role="status">{notice}</p>}
   {error&&<p className="a-admin-error" role="alert">{error}</p>}
 </div>;
 return <div className="a-access-workspace">
   {duplicateAlerts.some(a=>a.reviewed_at===null)&&<section className="a-panel a-admin-duplicate-alerts" role="region" aria-label="Intentos de acceso duplicado">
     <h2><span aria-hidden="true">⚠</span> Intentos de acceso duplicado</h2>
     {duplicateAlerts.filter(a=>a.reviewed_at===null).map(a=><div className="a-duplicate-alert" key={a.id}>
       <div><strong>{a.display_name}</strong>
         <small>{new Date(a.attempted_at).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})}</small>
         <small>{a.platform} · {a.operating_system} · {a.device_name}</small>
       </div>
       <button type="button" disabled={duplicateBusy===a.id} onClick={()=>void reviewDuplicateAlert(a.id)}>
         {duplicateBusy===a.id?'Guardando…':'Marcar revisada'}
       </button>
     </div>)}
     {duplicateAlerts.filter(a=>a.reviewed_at===null).length===60&&<small>Se muestran las 60 alertas más recientes. El historial continúa en Cloudflare.</small>}
   </section>}
   <section className="a-panel a-member-add">
     <h2>Añadir miembro</h2>
     <form className="a-member-form" onSubmit={addMember}>
       <label htmlFor="new-musician-name">Nombre del músico</label>
       <input id="new-musician-name" type="text" value={name}
         onChange={event=>setName(event.target.value)} autoCapitalize="words"
         autoCorrect="off" maxLength={28} placeholder="Ej. María José" required/>
       <button type="submit" disabled={busy||!name.trim()}>{busy?'Guardando…':'Añadir y autorizar'}</button>
     </form>
     {notice&&<p className="a-member-notice" role="status">{notice}</p>}
     {cleanupRetry&&<button type="button" disabled={cleanupBusy} onClick={()=>void retryMediaCleanup()}>
       {cleanupBusy?'Limpiando archivos…':'Reintentar limpieza R2 de '+cleanupRetry.name}
     </button>}
     {error&&<p className="a-admin-error" role="alert">{error}</p>}
   </section>
   <AdminMemberDirectory
     members={members} loaded={loaded} expanded={expanded}
     history={history} historyLoading={historyLoading} historyErrors={historyErrors} activityRevision={activityRevision}
     impact={impact} impactLoading={impactLoading} impactErrors={impactErrors}
     removing={removing} busy={busy} releaseBusy={releaseBusy}
     onToggleMember={toggleMember} onLoadHistory={loadHistory} onRemoveMember={removeMember}
     onReleaseInstallation={releaseInstallation} onInspectMemberData={inspectMemberData}
   />
 </div>;
}
