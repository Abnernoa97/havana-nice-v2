import {memberNoticeMessage,memberNoticeSection,type MemberNoticeScope,type MemberNoticeActivity} from '@havana/shared';
import './member-notices.css';
export default function MemberNotices({activity,scope}:{activity:MemberNoticeActivity;scope:MemberNoticeScope}){
 const {inbox,loading,error,marking,refresh,mark}=activity;
 const {items,unread}=memberNoticeSection(inbox,scope);
 const admin=scope==='admin';
 return <section className="hn-notices" aria-label={admin?'Comunicados de Administración':'Actividad personal'}>
  <div className="hn-notices-header">
   <div><h2>{admin?'Comunicados de Administración':'Tu actividad'}</h2><p>{unread} {unread===1?'aviso sin leer':'avisos sin leer'}</p></div>
   <button type="button" onClick={()=>void refresh(true)}>Actualizar</button>
  </div>
  {inbox.sections&&unread>0&&<button className="hn-notices-readall" type="button"
   disabled={marking} onClick={()=>void mark(undefined,scope)}>Marcar todas como leídas</button>}
  {error&&<p className="hn-notices-error" role="alert">{error}</p>}
  {loading?<p className="hn-notices-empty" role="status">Cargando actividad…</p>:
   !items.length?<p className="hn-notices-empty">{admin?'Aquí aparecerán los comunicados de Administración.':'Aquí aparecerán las novedades, reacciones y comentarios.'}</p>:
   <div className="hn-notices-list">
    {items.map(item=><article key={item.id}
     className={'hn-notice'+(item.readAt?'':' hn-notice-unread')}>
     <div className="hn-notice-dot" aria-hidden="true">{item.readAt?'':'•'}</div>
     <div className="hn-notice-copy">
      <strong>{memberNoticeMessage(item)}</strong>
      {item.preview&&<p>{item.preview}</p>}
      {item.kind==='admin.announcement'&&item.targetId.startsWith('https://')&&
       <a href={item.targetId} target="_blank" rel="noopener noreferrer" className="hn-notice-external-link">Abrir enlace</a>}
      <small>{new Date(item.createdAt).toLocaleString('es-MX',
       {dateStyle:'medium',timeStyle:'short'})}</small>
     </div>
     {!item.readAt&&<button type="button" aria-label={'Marcar como leída: '+item.name}
      disabled={marking} onClick={()=>void mark(item.id)}>Leída</button>}
    </article>)}
   </div>}
 </section>;
}
