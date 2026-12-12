// Private Admin broadcast attachments: one R2 object per broadcast.
import {sha256Hex} from '../../shared/crypto-helpers.js';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const TYPES=new Set(['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/quicktime','video/webm']);
const DAY=86400000,GRANT_MS=20*60*1000;
const json=(value,status,origin)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'private,no-store','access-control-allow-origin':origin||'https://havana-nice-v2.pages.dev','vary':'Origin','referrer-policy':'no-referrer'}});
export async function uploadAnnouncementMedia(request,env,origin){
 const mime=(request.headers.get('content-type')||'').split(';')[0].toLowerCase().trim();
 if(!TYPES.has(mime))return json({error:'Formato no compatible. Usa JPG, PNG, WebP, GIF, AVIF, MP4, MOV o WebM.'},415,origin);
 const size=Number(request.headers.get('content-length'));
 if(!Number.isSafeInteger(size)||size<1||!request.body)return json({error:'Archivo vacío o tamaño desconocido.'},400,origin);
 if(size>(mime.startsWith('image/')?15:64)*1024*1024)return json({error:'Máximo 15 MiB por imagen o 64 MiB por video.'},413,origin);
 if(!env.MEDIA_BUCKET)return json({error:'Almacenamiento no disponible.'},503,origin);
 const id=crypto.randomUUID(),key='admin-announcements/'+id,now=Date.now();
 try{
  const saved=await env.MEDIA_BUCKET.put(key,request.body,{httpMetadata:{contentType:mime},customMetadata:{module:'admin-announcements-v2'}});
  if(!saved||saved.size!==size){await env.MEDIA_BUCKET.delete(key).catch(()=>{});return json({error:'Transferencia incompleta.'},400,origin);}
  try{
   await env.DB.prepare('INSERT INTO admin_announcement_media(id,object_key,mime_type,size_bytes,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind(id,key,mime,size,now,now+DAY).run();
  }catch(e){await env.MEDIA_BUCKET.delete(key).catch(()=>{});throw e;}
  return json({id,mimeType:mime,sizeBytes:size},201,origin);
 }catch{return json({error:'No se pudo guardar el adjunto privado.'},503,origin);}
}
export async function announcementMediaMetadata(env,rows){
 if(!rows.length)return new Map();
 try{
  const result=await env.DB.prepare('SELECT id,mime_type,size_bytes FROM admin_announcement_media WHERE publish_nonce IS NOT NULL AND id IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...new Set(rows.map(r=>r.broadcast_id).filter(Boolean))])).all();
  return new Map((result.results||[]).map(row=>[row.id,{kind:row.mime_type.startsWith('video/')?'video':'photo',mimeType:row.mime_type,sizeBytes:row.size_bytes}]));
 }catch{return new Map();}
}
export async function handleAnnouncementMedia(request,env,url,origin,verifySession){
 const path=url.pathname;
 if(path.startsWith('/api/notices/media/file/')){
  if(request.method!=='GET'&&request.method!=='HEAD')return json({error:'Método no permitido.'},405,origin);
  const grant=path.slice('/api/notices/media/file/'.length);
  if(!/^[a-f0-9]{32}$/.test(grant))return json({error:'Archivo no disponible.'},404,origin);
  try{
   const row=await env.DB.prepare('SELECT a.object_key,a.mime_type FROM admin_announcement_media_grants g JOIN admin_member_announcements n ON n.id=g.notice_id JOIN admin_announcement_media a ON a.id=n.broadcast_id AND a.publish_nonce IS NOT NULL JOIN chat_members m ON m.actor_id=n.recipient_id AND m.active=1 WHERE g.token_hash=? AND g.expires_at>?').bind(await sha256Hex(grant),Date.now()).first();
   if(!row||!env.MEDIA_BUCKET)return json({error:'Archivo no disponible.'},404,origin);
   const object=await env.MEDIA_BUCKET.get(row.object_key,request.headers.has('range')?{range:request.headers}:{});
   if(!object)return json({error:'Archivo no disponible.'},404,origin);
   const h=new Headers({'content-type':row.mime_type,'cache-control':'private,no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox",'content-disposition':'inline','referrer-policy':'no-referrer','accept-ranges':'bytes','access-control-allow-origin':origin||'https://havana-nice-v2.pages.dev','vary':'Origin'});
   let status=200;h.set('content-length',String(object.size));
   if(request.headers.has('range')&&typeof object.range?.offset==='number'&&typeof object.range?.length==='number'){
    const start=object.range.offset,len=object.range.length;
    h.set('content-range','bytes '+start+'-'+(start+len-1)+'/'+object.size);h.set('content-length',String(len));status=206;
   }
   return new Response(request.method==='HEAD'?null:object.body,{status,headers:h});
  }catch{return json({error:'Archivo no disponible.'},404,origin);}
 }
 const actor=await verifySession(env,(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,''));
 if(!actor)return json({error:'No autorizado.'},401,origin);
 const id=path.slice('/api/notices/media/'.length);
 if(request.method!=='POST'||!UUID.test(id))return json({error:'Archivo no disponible.'},404,origin);
 try{
  const row=await env.DB.prepare('SELECT n.id FROM admin_member_announcements n JOIN admin_announcement_media a ON a.id=n.broadcast_id AND a.publish_nonce IS NOT NULL JOIN chat_members m ON m.actor_id=n.recipient_id AND m.active=1 WHERE n.id=? AND n.recipient_id=?').bind(id,actor.actorId).first();
  if(!row)return json({error:'Archivo no disponible.'},404,origin);
  const grant=crypto.randomUUID().replace(/-/g,''),expiresAt=Date.now()+GRANT_MS;
  await env.DB.prepare('INSERT INTO admin_announcement_media_grants(token_hash,notice_id,expires_at) VALUES(?,?,?)').bind(await sha256Hex(grant),id,expiresAt).run();
  return json({url:'/api/notices/media/file/'+grant,expiresAt},200,origin);
 }catch{return json({error:'No se pudo abrir el adjunto.'},503,origin);}
}
export async function cleanupAnnouncementMedia(env){
 // Only unused uploads; published originals are never removed here.
 try{
  const now=Date.now();
  await env.DB.prepare('DELETE FROM admin_announcement_media_grants WHERE token_hash IN (SELECT token_hash FROM admin_announcement_media_grants WHERE expires_at<=? LIMIT 300)').bind(now).run();
  const drafts=(await env.DB.prepare('SELECT id,object_key FROM admin_announcement_media WHERE publish_nonce IS NULL AND expires_at<=? LIMIT 12').bind(now).all()).results||[];
  for(const row of drafts){
   await env.MEDIA_BUCKET.delete(row.object_key);
   await env.DB.prepare('DELETE FROM admin_announcement_media WHERE id=? AND publish_nonce IS NULL AND expires_at<=?').bind(row.id,now).run();
  }
 }catch{/* Optional migration; never block other maintenance. */}
}
