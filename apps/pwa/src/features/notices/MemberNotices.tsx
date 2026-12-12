import {memberNoticeMessage,memberNoticeSection,type MemberNoticeScope,type MemberNoticeActivity} from '@havana/shared';
import './member-notices.css';
import NoticeAttachment from './NoticeAttachment';
export default function MemberNotices({activity,scope,token}:{activity:MemberNoticeActivity;scope:MemberNoticeScope;token:string}){
 const {inbox,loading,error,marking,refresh,mark}=activity;
 const {items,unread}=memberNoticeSection(inbox,scope);
 const admin=scope==='admin';
 return <section className="hn-notices" aria-label={admin?'Comunicados de Administración':'Actividad personal'}>
  {!admin&&<div className="hn-notices-header"><h2>Tu actividad</h2></div>}
  {inbox.sections&&unread>0&&<button className="hn-notices-readall" type="button"
   disabled={marking} onClick={()=>void mark(undefined,scope)}>Marcar todas como leídas</button>}
  {error&&<p className="hn-notices-error" role="alert">{error}</p>}
  {loading?<p className="hn-notices-empty" role="status">Cargando actividad…</p>:
   !items.length?<p className="hn-notices-empty">{admin?'Sin notificaciones.':'Sin actividad.'}</p>:
   <div className="hn-notices-list">
    {items.map(item=><article key={item.id}
     className={'hn-notice'+(item.readAt?'':' hn-notice-unread')+(item.attachment?' hn-notice-with-media':'')}>
     {!item.readAt&&<div className="hn-notice-dot" aria-hidden="true">•</div>}
     <div className="hn-notice-copy">
      <strong>{memberNoticeMessage(item)}</strong>
      {item.preview&&<p>{item.preview}</p>}
      {item.attachment&&<NoticeAttachment key={token+item.id} token={token} id={item.id} attachment={item.attachment}/>}
      {item.kind==='admin.announcement'&&item.targetId.startsWith('https://')&&
       <a href={item.targetId} target="_blank" rel="noopener noreferrer" className="hn-notice-external-link">Abrir enlace ↗</a>}
      {!admin&&<small>{new Date(item.createdAt).toLocaleString('es-MX',
       {dateStyle:'medium',timeStyle:'short'})}</small>}
     </div>
     {!item.readAt&&<button type="button" aria-label={'Marcar como leída: '+item.name}
      disabled={marking} onClick={()=>void mark(item.id)}>Leída</button>}
    </article>)}
   </div>}
 </section>;
}
