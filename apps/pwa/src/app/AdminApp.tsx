import {useEffect,useState} from 'react';
import AdminChatAccess from '../features/admin/AdminChatAccess';

// The admin-only navigation is deliberately flat. Authentication/session,
// permissions and every destructive action stay in their original modules.
type Tab='home'|'chat'|'repertoire'|'calendar'|'family'|'access'|'memory'|'audio'|'notices'|'settings';
type WorkTab=Exclude<Tab,'home'|'settings'>;
type NavItem={id:Tab;name:string;icon:string};
const tabs:{id:WorkTab;name:string;icon:string}[]=[
 {id:'chat',name:'Chat',icon:'◉'},
 {id:'repertoire',name:'Repertorio',icon:'♫'},
 {id:'calendar',name:'Calendario',icon:'▦'},
 {id:'family',name:'Familia',icon:'▣'},
 {id:'audio',name:'Audio',icon:'♪'},
 {id:'notices',name:'Notificaciones',icon:'✉'},
 {id:'access',name:'Acceso a músicos',icon:'♙'},
 {id:'memory',name:'Resumen de memoria',icon:'◫'},
];
const home:NavItem={id:'home',name:'Home',icon:'⌂'};
const settings:NavItem={id:'settings',name:'Ajustes',icon:'⚙'};
const quickTabs:NavItem[]=[home,...tabs.filter(item=>['chat','repertoire','calendar','notices'].includes(item.id))];
function AdminNavIcon({item}:{item:NavItem}){
 if(item.id==='home')return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10 12 3l9 7v10h-6v-7H9v7H3z"/></svg>;
 if(item.id==='settings')return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3h4l.6 2.5 2 .9 2.2-1.3 2.8 2.8-1.3 2.2.9 2 2.5.6v4l-2.5.6-.9 2-2.2-1.3-2 .9-.6 2.5h-4L9 19l-2-.9-2.2 1.3L2 16.6l1.3-2.2-.9-2L0 11.8v-4l2.5-.6.9-2L5.6 4l2.2 1.3 2-.9z" transform="translate(1 0) scale(.92)"/><circle cx="12" cy="12" r="3"/></svg>;
 return <>{item.icon}</>;
}
export default function AdminApp(){
 const [tab,setTab]=useState<Tab>('home');
 useEffect(()=>{
  window.history.replaceState({...window.history.state,havanaAdminTab:'home'},'');
  const back=()=>{const state=window.history.state as {havanaAdminTab?:Tab}|null;
   setTab(state?.havanaAdminTab||'home');window.scrollTo({top:0,behavior:'instant'});};
  window.addEventListener('popstate',back);
  return()=>window.removeEventListener('popstate',back);
 },[]);
 const [installEvent,setInstallEvent]=useState<Event|null>(null);
 const [updatePending,setUpdatePending]=useState(false);
 const current=[home,...tabs,settings].find(item=>item.id===tab);
 useEffect(()=>{
  const handler=()=>setUpdatePending(true);
  if(document.documentElement.dataset.adminUpdatePending==='true')setUpdatePending(true);
  window.addEventListener('havana-admin-update-pending',handler);
  return()=>window.removeEventListener('havana-admin-update-pending',handler);
 },[]);
 useEffect(()=>{
  const capture=(event:Event)=>{event.preventDefault();setInstallEvent(event);};
  window.addEventListener('beforeinstallprompt',capture);
  return()=>window.removeEventListener('beforeinstallprompt',capture);
 },[]);
 function install(){
  const e=installEvent as (Event&{prompt:()=>Promise<void>;userChoice:Promise<unknown>})|null;
  if(!e)return;
  void e.prompt().then(()=>e.userChoice).finally(()=>setInstallEvent(null));
 }
 const navigate=(next:Tab)=>{
  if(next===tab)return;
  window.history.pushState({...window.history.state,havanaAdminTab:next},'');
  setTab(next);window.scrollTo({top:0,behavior:'instant'});
 };
 const goBack=()=>{if(tab!=='home')window.history.back();};
 const navButton=(item:NavItem)=><button key={item.id} type="button"
  aria-current={tab===item.id?'page':undefined}
  className={tab===item.id?'active':''} onClick={()=>navigate(item.id)}>
  <span aria-hidden="true"><AdminNavIcon item={item}/></span><span>{item.name}</span>
 </button>;
 return <div className="a-shell visual-shell hn-admin-editorial hn-admin-minimal">
  <header className="a-header visual-header hn-admin-minimal-header">
   <button type="button" className="hn-admin-brand-button" aria-label="Inicio del Administrador"
    onClick={()=>navigate('home')}>
    <strong>HAVANA NICE</strong><small>ADMINISTRADOR</small>
   </button>
   <div className="a-header-tools">
    {installEvent&&<button className="a-install" type="button" onClick={install}>Instalar</button>}
    <button type="button" className="hn-admin-settings-shortcut" aria-label="Ajustes del Administrador"
     aria-current={tab==='settings'?'page':undefined} onClick={()=>navigate('settings')}><AdminNavIcon item={settings}/></button>
   </div>
  </header>
  <div className="a-layout visual-layout">
   <aside className="a-side visual-side">
    <nav aria-label="Secciones del Administrador">{[home,...tabs,settings].map(navButton)}</nav>
   </aside>
   <main className="a-main visual-content" id="admin-content">
    {tab==='home'?<div className="hn-admin-plain-menu" aria-label="Funciones del Administrador">
     {tabs.map(item=><button type="button" key={item.id} onClick={()=>navigate(item.id)}
      className="hn-admin-plain-item">
      <span className="hn-admin-plain-icon" aria-hidden="true">{item.icon}</span>
      <span className="hn-admin-plain-title">{item.name}</span>
      <span aria-hidden="true" className="hn-admin-plain-arrow">›</span>
     </button>)}
    </div>:<div className="a-title hn-admin-simple-title">
      <button type="button" onClick={goBack} aria-label="Regresar">‹</button>
      <h1>{current?.name}</h1>
     </div>}
    {updatePending&&<div className="a-admin-update-pending" role="status">
     Hay una actualización preparada. Se aplicará cuando cierres sesión.
    </div>}
    {/* The authenticated admin controller stays mounted even when HOME is shown:
        tab changes must never discard a valid private session. */}
    <div hidden={tab==='home'} className="hn-admin-auth-workspace">
     <AdminChatAccess section={tab==='home'?'access':tab} onOpenAccess={()=>navigate('access')} onOpenMemory={()=>navigate('memory')}/>
    </div>
   </main>
  </div>
  <nav className="a-bottom visual-bottom-nav" aria-label="Funciones del Administrador">
   {quickTabs.map(navButton)}
  </nav>
 </div>;
}
