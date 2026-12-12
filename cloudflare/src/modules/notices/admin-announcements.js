// Administrator announcements: separate system identity, no impersonated musician.
// Only an authenticated Admin may broadcast. D1 inbox survives push delivery failure.
import {verifyAdminSession} from '../admin/admin-auth.js';
import {queueNoticePush} from './push-center.js';
import {notifyFamilyClients} from '../family/family-realtime.js';
import {uploadAnnouncementMedia,announcementMediaMetadata} from './announcement-media.js';
const BASE='/api/chat/admin/announcements',UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
async function adminAttachment(request,env,id,origin,respond){
 try{
  const row=await env.DB.prepare('SELECT a.object_key,a.mime_type FROM admin_announcement_media a WHERE a.id=? AND a.publish_nonce IS NOT NULL AND EXISTS(SELECT 1 FROM admin_member_announcements n WHERE n.broadcast_id=a.id)').bind(id).first();
  if(!row||!env.MEDIA_BUCKET)return respond({error:'Archivo no disponible.'},404,origin);
  const object=await env.MEDIA_BUCKET.get(row.object_key);
  if(!object)return respond({error:'Archivo no disponible.'},404,origin);
  return new Response(object.body,{headers:{'content-type':row.mime_type,'content-length':String(object.size),'cache-control':'private,no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox",'content-disposition':'inline','referrer-policy':'no-referrer','access-control-allow-origin':origin||'https://havana-nice-v2.pages.dev','vary':'Origin'}});
 }catch{return respond({error:'No se pudo abrir el archivo.'},503,origin);}
}
async function changeAnnouncement(request,env,id,origin,respond){
 try{
  if(request.method==='GET'){
   const rows=(await env.DB.prepare('SELECT n.recipient_id,m.display_name,n.read_at FROM admin_member_announcements n JOIN chat_members m ON m.actor_id=n.recipient_id WHERE n.broadcast_id=? ORDER BY m.display_name').bind(id).all()).results||[];
   if(!rows.length)return respond({error:'Notificación no disponible.'},404,origin);
   return respond({recipients:rows.map(r=>({name:r.display_name,readAt:r.read_at}))},200,origin);
  }
  if(request.method==='DELETE'){
   // Delete only this broadcast's inbox rows and pending push deliveries. The
   // attachment original stays in private R2; existing member grants cascade.
   const result=await env.DB.batch([
    env.DB.prepare("UPDATE member_push_outbox SET abandoned_at=? WHERE kind='admin.announcement' AND target_id=? AND delivered_at IS NULL AND abandoned_at IS NULL").bind(Date.now(),id),
    env.DB.prepare('DELETE FROM admin_member_announcements WHERE broadcast_id=?').bind(id)
   ]);
   if(!Number(result[1]?.meta?.changes))return respond({error:'Notificación no disponible.'},404,origin);
   await notifyFamilyClients(env);
   return respond({ok:true},200,origin);
  }
  if(request.method!=='PUT')return respond({error:'Método no permitido'},405,origin);
  let data;try{data=await request.json();}catch{return respond({error:'Solicitud inválida'},400,origin);}
  if(typeof data?.message!=='string'||typeof data?.url!=='string')return respond({error:'Completa los datos de la notificación.'},400,origin);
  const message=data.message.normalize('NFC').trim(),raw=data.url.trim();
  if(message.length<1||message.length>160)return respond({error:'Escribe un mensaje de 1 a 160 caracteres.'},400,origin);
  let link='';
  if(raw){try{const parsed=new URL(raw);if(parsed.protocol!=='https:'||parsed.username||parsed.password||raw.length>700)throw Error();link=parsed.href;}catch{return respond({error:'Utiliza un enlace HTTPS válido.'},400,origin);}}
  // Keep original delivery IDs, recipients, read state, dates and attachment.
  // Never resend push; only update a still-pending delivery's message.
  const result=await env.DB.batch([
   env.DB.prepare('UPDATE admin_member_announcements SET preview=?,target_id=? WHERE broadcast_id=?').bind(message,link,id),
   env.DB.prepare("UPDATE member_push_outbox SET body=? WHERE kind='admin.announcement' AND target_id=? AND delivered_at IS NULL AND abandoned_at IS NULL AND EXISTS(SELECT 1 FROM admin_member_announcements WHERE broadcast_id=?)").bind(message,id,id)
  ]);
  if(!Number(result[0]?.meta?.changes))return respond({error:'Notificación no disponible.'},404,origin);
  await notifyFamilyClients(env);return respond({ok:true},200,origin);
 }catch{return respond({error:'No se pudo actualizar la notificación.'},503,origin);}
}

export async function handleAdminAnnouncements(request,env,url,origin,respond){
 if(!await verifyAdminSession(request,env))
  return respond({error:'Acceso administrativo necesario.'},401,origin);
 if(url.pathname==='/api/chat/admin/announcements/media'&&request.method==='PUT')return uploadAnnouncementMedia(request,env,origin);
 if(url.pathname.startsWith(BASE+'/')){
  const suffix=url.pathname.slice(BASE.length+1).split('/');
  if(!UUID.test(suffix[0])||suffix.length>2)return respond({error:'Notificación no disponible.'},404,origin);
  if(suffix.length===2)return suffix[1]==='media'&&request.method==='GET'?adminAttachment(request,env,suffix[0],origin,respond):respond({error:'Ruta no encontrada'},404,origin);
  return changeAnnouncement(request,env,suffix[0],origin,respond);
 }
 if(url.pathname!==BASE)return respond({error:'Ruta no encontrada'},404,origin);
 if(request.method==='GET'){
  try{
   const cursor=url.searchParams.get('cursor')||'';
   const before=cursor.match(/^(\d{1,16}):([a-f0-9-]{36})$/i);
   if(cursor&&(!before||!UUID.test(before[2])||!Number.isSafeInteger(Number(before[1]))))
    return respond({error:'Página de notificaciones inválida.'},400,origin);
   const query=env.DB.prepare(
    "SELECT broadcast_id,preview AS message,target_id AS url,created_at AS createdAt,COUNT(*) AS recipients "+
    "FROM admin_member_announcements "+(before?"WHERE created_at<? OR (created_at=? AND broadcast_id<?) ":"")+
    "GROUP BY broadcast_id ORDER BY createdAt DESC,broadcast_id DESC LIMIT 41");
   const result=await (before?query.bind(Number(before[1]),Number(before[1]),before[2]):query).all();
   const all=result.results||[],rows=all.slice(0,40),media=await announcementMediaMetadata(env,rows);
   const last=rows[rows.length-1];
   return respond({items:rows.map(row=>({...row,attachment:media.get(row.broadcast_id)||null})),nextCursor:all.length>40&&last?last.createdAt+':'+last.broadcast_id:null},200,origin);
  }catch{return respond({error:'Historial de notificaciones aún no disponible.'},503,origin);}
 }
 if(request.method!=='POST')return respond({error:'Método no permitido'},405,origin);
 let data;
 try{data=await request.json();}catch{return respond({error:'Solicitud inválida'},400,origin);}
 const attachmentId=data?.attachmentId;
 if(attachmentId!==undefined&&attachmentId!==null&&(typeof attachmentId!=='string'||!/^[a-f0-9-]{36}$/i.test(attachmentId)))return respond({error:'Adjunto inválido.'},400,origin);
 let message=typeof data?.message==='string'?data.message.normalize('NFC').trim():'';
 if(attachmentId&&!message)message='Nuevo archivo de Administración';
 const urlValue=typeof data?.url==='string'?data.url.trim():'';
 let link='';
 if(urlValue){
  try{
   const parsed=new URL(urlValue);
   if(parsed.protocol!=='https:'||parsed.username||parsed.password||urlValue.length>700)
    throw Error('Enlace inválido');
   link=parsed.href;
  }catch{return respond({error:'Utiliza un enlace HTTPS válido.'},400,origin);}
 }
 if(message.length<1||message.length>160)
  return respond({error:'Escribe un mensaje de 1 a 160 caracteres.'},400,origin);
 const targets=Array.isArray(data?.recipientIds)&&data.recipientIds.length<=120?
  [...new Set(data.recipientIds.filter(v=>typeof v==='string'))]:null;
 if(!targets?.length)return respond({error:'Selecciona uno o más músicos.'},400,origin);
 let members;
 try{
  members=(await env.DB.prepare('SELECT actor_id FROM chat_members WHERE active=1').all()).results||[];
 }catch{return respond({error:'No se pudo comprobar el equipo.'},503,origin);}
 const permitted=new Set(members.map(m=>m.actor_id));
 if(targets.some(id=>!permitted.has(id)))
  return respond({error:'Hay integrantes que ya no están autorizados.'},409,origin);
 const id=attachmentId||crypto.randomUUID(),now=Date.now(),nonce=crypto.randomUUID();
 const ids=targets.map(()=>crypto.randomUUID());
 try{
  const batch=targets.map((actorId,i)=>attachmentId?env.DB.prepare(
   "INSERT INTO admin_member_announcements(id,broadcast_id,recipient_id,kind,target_id,preview,created_at) SELECT ?,?,?,'admin.announcement',?,?,? WHERE EXISTS (SELECT 1 FROM admin_announcement_media WHERE id=? AND publish_nonce=?)"
  ).bind(ids[i],id,actorId,link,message,now,id,nonce):env.DB.prepare(
   "INSERT INTO admin_member_announcements(id,broadcast_id,recipient_id,kind,target_id,preview,created_at) VALUES(?,?,?,'admin.announcement',?,?,?)"
  ).bind(ids[i],id,actorId,link,message,now));
  if(attachmentId){
   const result=await env.DB.batch([env.DB.prepare('UPDATE admin_announcement_media SET publish_nonce=? WHERE id=? AND publish_nonce IS NULL AND expires_at>?').bind(nonce,id,now),...batch]);
   if(Number(result[0]?.meta?.changes)!==1)return respond({error:'El adjunto ya se publicó o caducó. Revisa el historial antes de reenviar.'},409,origin);
  }else await env.DB.batch(batch);
 }catch{return respond({error:'No se pudieron guardar los avisos.'},503,origin);}
 // Notification inbox is authoritative. Push may fail without losing the sent notice.
 await Promise.all(targets.map((recipientId,i)=>queueNoticePush(env,{
  noticeId:ids[i],recipientId,kind:'admin.announcement',targetId:id,
  title:'HAVANA NICE · Administración',body:message,
 }).catch(()=>0)));
 await notifyFamilyClients(env);
 return respond({ok:true,broadcastId:id,recipients:targets.length},201,origin);
}
