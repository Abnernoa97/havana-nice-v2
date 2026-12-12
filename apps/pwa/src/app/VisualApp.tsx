import {lazy,Suspense,memo,useEffect,useLayoutEffect,useRef,useState,type TouchEvent} from 'react';
import {usePwaMemberProfiles,PwaProfileLive} from '../features/profile/usePwaMemberProfiles';
import MemberProfilePanel from '../features/profile/MemberProfilePanel';
import PrivateProfileAvatar from '../features/profile/PrivateProfileAvatar';
import '../features/profile/profile.css';
import {usePwaUnreadNotices} from '../features/notices/usePwaUnreadNotices';
import type {PwaPushControl} from '../features/notices/usePwaPush';
import {logMemberActivity,MEMBER_MODULES,memberNoticeSection,type MemberScreen} from '@havana/shared';
// Each module is a separate on-demand production chunk. The HOME shell and
// existing authorized session stay mounted; no routes, APIs or data flow change.
const CalendarAccordion=lazy(()=>import('../features/calendar/CalendarAccordion'));
const MemberRepertoire=lazy(()=>import('../features/repertoire/MemberRepertoire'));
const MemberMusicians=lazy(()=>import('../features/musicians/MemberMusicians'));
const MemberFamily=lazy(()=>import('../features/family/MemberFamily'));
const MemberHome=lazy(()=>import('../features/home/MemberHome'))
const MemberNotices=lazy(()=>import('../features/notices/MemberNotices'));
const MemberAudio=lazy(()=>import('../features/audio/MemberAudio'));

type Props={
  displayName?:string;
  active?:Exclude<MemberScreen,'chat'>;
  onNavigate?:(screen:MemberScreen)=>void;
  preview?:boolean;
  token?:string;
  calendarRevision?:number;
  catalogInvalidation?:number;
  push?:PwaPushControl;
  actorId?:string;
};
const notes:Record<Exclude<MemberScreen,'chat'|'home'>,string>={
  calendar:'El Calendario mostrará los eventos reales y sus horarios al conectar el Administrador.',
  repertoire:'Las canciones y listas estarán disponibles cuando se conecten los datos reales.',
  musicians:'La lista de integrantes requiere la sesión autorizada del equipo.',
  family:'Las fotografías y los videos privados se muestran al entrar con una sesión autorizada. BOOK HAVANA NICE muestra las páginas que publique Administración.',
  notices:'Las notificaciones estarán disponibles cuando activemos su sistema privado.',
  audio:'Audios privados del equipo y sus portadas.',
};
// Reuses the existing visual shell for the member HOME after successful login.
// /visual.html remains presentation-only; it cannot open Chat or issue a session.
function VisualApp({displayName,active,onNavigate,preview=false,token,actorId,calendarRevision=0,catalogInvalidation=0,push}:Props){
  const [profileOpen,setProfileOpen]=useState(false);
  const [profileActivity,setProfileActivity]=useState(false);
  const closeProfile=()=>{setProfileActivity(false);setProfileOpen(false);};
  const [audioOpened,setAudioOpened]=useState(active==='audio'||active==='home');
  const [storyEpoch,setStoryEpoch]=useState(0);
  // Temporary local A/B diagnostic. Normal behavior is unchanged until the
  // musician explicitly asks to isolate the audio player in the story viewer.
  const [audioIsolated,setAudioIsolated]=useState(false);
  useEffect(()=>{
   const change=(event:Event)=>setAudioIsolated((event as CustomEvent<boolean>).detail===true);
   window.addEventListener('hn-local-diagnostic-audio',change);
   return()=>window.removeEventListener('hn-local-diagnostic-audio',change);
  },[]);
  const profile=usePwaMemberProfiles(token,actorId);
  const own=profile.own;
  const [previewScreen,setPreviewScreen]=useState<MemberScreen>('home');
  const edgeStart=useRef<{x:number;y:number}|null>(null);
  const screen=active??previewScreen;
  const activity=usePwaUnreadNotices(preview?undefined:token,storyEpoch+calendarRevision,screen==='notices'||profileOpen&&profileActivity);
  const unreadNotices=Math.min(99,memberNoticeSection(activity.inbox,'admin').unread);
  const unreadActivity=Math.min(99,memberNoticeSection(activity.inbox,'activity').unread);
  // iOS standalone HOME must never drag the document itself: only the Lounge
  // scrolls. Release the lock on navigation so Chat, BOOK and dialogs retain
  // their own viewport policies.
  useLayoutEffect(()=>{
    if(screen!=='home')return;
    document.documentElement.classList.add('hn-home-viewport-lock');
    document.body.classList.add('hn-home-viewport-lock');
    window.scrollTo(0,0);
    return()=>{
      document.documentElement.classList.remove('hn-home-viewport-lock');
      document.body.classList.remove('hn-home-viewport-lock');
    };
  },[screen]);
  useEffect(()=>{if(screen==='audio'||screen==='home')setAudioOpened(true);},[screen]);
  const navigate=(target:MemberScreen)=>{
    if(target==='chat'&&!onNavigate)return; // Public preview never opens private Chat.
    if(onNavigate)onNavigate(target);
    else setPreviewScreen(target);
  };
  const edgeBegin=(event:TouchEvent<HTMLDivElement>)=>{
    const t=event.changedTouches[0];
    edgeStart.current=t&&t.clientX<26?{x:t.clientX,y:t.clientY}:null;
  };
  const edgeFinish=(event:TouchEvent<HTMLDivElement>)=>{
    const s=edgeStart.current,t=event.changedTouches[0];edgeStart.current=null;
    if(!s||!t||profileOpen||profile.phase==='missing'||screen==='home'||screen==='chat')return;
    if((event.target as HTMLElement).closest('dialog,[role="dialog"],input,textarea,[contenteditable]'))return;
    if(t.clientX-s.x>95&&Math.abs(t.clientY-s.y)<65)navigate('home');
  };
  const selected=MEMBER_MODULES.find(item=>item.id===screen);
  const tabs=MEMBER_MODULES;
  return <div className={screen==='home'?'visual-shell hn-home-route':'visual-shell'}
   onTouchStart={edgeBegin} onTouchEnd={edgeFinish}>
    <header className="visual-header">
      <div><div className="visual-brand">HAVANA NICE</div><div className="visual-subtitle">ESPACIO DEL EQUIPO</div></div>
      <button type="button" className="visual-account" disabled={preview||profile.phase==='legacy'||profile.phase==='offline'||profile.phase==='checking'} onClick={()=>{if(token&&!preview)void logMemberActivity(token,'module.open','profile','iphone');setProfileOpen(true);}}
        aria-label={'Abrir perfil de '+(displayName||'integrante')}>
        <span className="visual-account-avatar"><PrivateProfileAvatar photoUrl={own?.photoUrl} photoVersion={own?.photoVersion} name={preview?'H':displayName||'H'} token={token} actorId={actorId} onImageFailure={()=>profile.retryPhoto(own?.actorId||'')}/></span>
        <span className="visual-account-label">{preview?'Vista previa':displayName||'Mi perfil'}</span>
        {unreadActivity>0&&<b className="hn-notices-count" aria-label={unreadActivity+' novedades de actividad'}>{unreadActivity}</b>}
      </button>
    </header>
    <div className="visual-layout">
      <aside className="visual-side" aria-label="Módulos de HAVANA NICE">
        <p className="visual-side-title">MÓDULOS</p>
        <button className={screen==='home'?'visual-nav active':'visual-nav'}
          aria-current={screen==='home'?'page':undefined} onClick={()=>navigate('home')} type="button">
          <span aria-hidden="true">⌂</span> Inicio
        </button>
        {tabs.map(item=><button key={item.id} type="button"
          className={screen===item.id?'visual-nav active':'visual-nav'}
          aria-current={screen===item.id?'page':undefined}
          onClick={()=>navigate(item.id)}>
          <span aria-hidden="true">{item.glyph}</span> {item.label}
          {item.id==='notices'&&unreadNotices>0&&<b className="hn-notices-count" aria-label={unreadNotices+' sin leer'}>{unreadNotices}</b>}
        </button>)}
        <div className="visual-side-note">Una sola identidad autorizada para HOME y Chat.</div>
      </aside>
      <main className={screen==='home'?'visual-content hn-home-viewport':'visual-content'} id="visual-content">
        {screen==='home'?<Suspense fallback={<div className="visual-empty" role="status">Abriendo Inicio…</div>}>
          <MemberHome token={token} displayName={displayName} actorId={actorId} profiles={profile.profiles} preview={preview} canEditProfile={profile.phase==='ready'||profile.phase==='missing'} onPhotoError={profile.retryPhoto} refreshVersion={storyEpoch}/>
        </Suspense>:<>
          {screen==='calendar'?<div className="visual-section-header visual-calendar-heading">
            <h1>Calendario</h1>
          </div>:screen==='repertoire'?<div className="visual-section-header hn-repertoire-title">
            <h1>Repertorio</h1>
            <button type="button" className="hn-open-audio"
              onClick={()=>navigate('audio')}>♫ Abrir Audio HAVANA NICE</button>
          </div>:screen==='family'?<div className="visual-section-header hn-family-page-title">
            <h1>Familia HAVANA NICE</h1>
          </div>:screen!=='audio'&&<div className="visual-section-header">
            <button className="visual-back" type="button" onClick={()=>navigate('home')}>‹ Inicio</button>
            <span className="visual-overline">HAVANA NICE / {selected?.label.toUpperCase()}</span>
            <h1>{selected?.label}</h1>
            {screen!=='notices'&&<p className="visual-intro">{selected?.description}</p>}
          </div>}
          <Suspense fallback={<div className="visual-empty" role="status" aria-live="polite">Abriendo módulo…</div>}>
           {screen==='calendar'&&token?<CalendarAccordion token={token} calendarRevision={calendarRevision} catalogInvalidation={catalogInvalidation}/>:
            screen==='repertoire'&&token?<MemberRepertoire token={token} calendarRevision={calendarRevision} catalogInvalidation={catalogInvalidation}/>:
            screen==='musicians'&&token?<MemberMusicians token={token}/>:
            screen==='family'&&token?<MemberFamily token={token}/>:
            screen==='notices'&&token?<MemberNotices activity={activity} scope="admin" token={token}/>:
            screen==='audio'?null:
            <div className="visual-empty">
             <span className="visual-empty-icon" aria-hidden="true">◇</span>
             <h3>Módulo en preparación</h3>
             <p>{screen!=='chat'&&screen!=='calendar'?notes[screen]:'Vista privada: entra desde tu sesión autorizada.'}</p>
            </div>}
          </Suspense>
        </>}
        {audioOpened&&token&&!audioIsolated&&<div className={screen==='home'?'hn-home-audio-scroll':'hn-audio-route-slot'}>
         <Suspense fallback={<div className="visual-empty" role="status">Abriendo Audio…</div>}>
          <MemberAudio token={token} active={screen==='audio'||screen==='home'} key={token}/>
         </Suspense>
        </div>}
      </main>
    </div>
    <nav className="visual-bottom-nav" aria-label="Navegación principal">
      {(['home','chat','calendar','repertoire','family','notices'] as MemberScreen[]).map(item=>{
        const module=MEMBER_MODULES.find(module=>module.id===item);
        return <button key={item} type="button" disabled={preview&&item==='chat'}
          className={screen===item?'active':''} aria-current={screen===item?'page':undefined}
          onClick={()=>navigate(item)}>
          <span aria-hidden="true">{module?.glyph||'⌂'}</span><small>{item==='family'?'Familia':module?.label||'Inicio'}</small>
           {item==='notices'&&unreadNotices>0&&<b className="hn-notices-count" aria-label={unreadNotices+' sin leer'}>{unreadNotices}</b>}
        </button>;
      })}
    </nav>
    {!preview&&token&&(screen==='home'||screen==='notices'||profileOpen||profile.phase==='missing')&&<PwaProfileLive token={token} onChange={()=>{if(screen==='home'||profileOpen||profile.phase==='missing')void profile.refresh();setStoryEpoch(n=>n+1);}}/>}
    {!preview&&token&&profile.phase==='checking'&&<div className="hn-profile-overlay" role="status">
      <div className="hn-profile-card">Comprobando tu perfil…</div>
    </div>}
    {!preview&&token&&(profile.phase==='missing'||profileOpen)&&profile.phase!=='checking'&&
     <MemberProfilePanel name={displayName||'integrante'} photo={own} token={token}
       required={profile.phase==='missing'} saving={profile.saving} error={profile.error}
       onUpload={profile.upload} onImageFailure={()=>profile.retryPhoto(own?.actorId||'')} onClose={closeProfile}
       activityUnread={unreadActivity} onOpenActivity={()=>{if(token)void logMemberActivity(token,'module.open','profile.activity','iphone');setProfileActivity(true);}} onBackActivity={()=>setProfileActivity(false)}
       activityContent={profileActivity&&profile.phase!=='missing'?<Suspense fallback={<p>Cargando actividad…</p>}><MemberNotices activity={activity} scope="activity" token={token}/></Suspense>:null}/>}
  </div>;
}
// Ignore background Chat deliveries when no HOME prop changed.
export default memo(VisualApp);
