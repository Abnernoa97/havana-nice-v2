// Only actual authenticated musician UI actions are recorded; never chat bodies, media or tokens.
const allowed=new Set(['home','chat','calendar','repertoire','musicians','family','notices','audio','book','profile','profile.activity']);
import {notifyAdminClients} from './admin-realtime.js';
const MAX_AGE=48*60*60*1000,MAX_BATCH=16;
function validAction(action,target){return ['module.open','audio.play','audio.listen'].includes(action)&&typeof target==='string'&&target.length>0&&target.length<=100;}
async function resolveActivity(env,actor,action,target){
 let detail='';
 if(action==='module.open'){
  if(allowed.has(target))detail=target;
  else if(/^calendar\.event:[0-9a-f-]{36}$/i.test(target)){
   const event=await env.DB.prepare('SELECT e.title FROM calendar_events e JOIN calendar_event_recipients r ON r.event_id=e.id WHERE e.id=? AND r.actor_id=?').bind(target.slice(15),actor.actorId).first();
   if(!event)return {status:404,error:'Evento no disponible'};
   detail='calendar.event:'+String(event.title).slice(0,100);
  }else if(/^story\.view:[0-9a-f-]{36}$/i.test(target)){
   const story=await env.DB.prepare('SELECT m.display_name FROM member_stories s JOIN chat_members m ON m.actor_id=s.actor_id WHERE s.id=? AND s.expires_at>? AND m.active=1').bind(target.slice(11),Date.now()).first();
   if(!story)return {status:404,error:'Estado no disponible'};
   detail='story.view:'+String(story.display_name).slice(0,80);
  }else if(/^family\.album:member:(?:[a-z0-9_-]{1,28}|[0-9a-f-]{36})$/i.test(target)){
   const member=await env.DB.prepare('SELECT display_name FROM chat_members WHERE actor_id=? AND active=1').bind(target.slice(13)).first();
   if(!member)return {status:404,error:'Álbum no disponible'};
   detail='family.album:'+String(member.display_name).slice(0,80);
  }else return {status:400,error:'Sección inválida'};
 }else{
  if(!/^[0-9a-f-]{36}$/i.test(target))return {status:400,error:'Audio inválido'};
  const track=await env.DB.prepare('SELECT title FROM audio_tracks WHERE id=? AND published=1')
   .bind(target).first();
  if(!track)return {status:404,error:'Audio no disponible'};
  detail=String(track.title).slice(0,100);
 }
 return {status:200,detail};
}
async function batchActivity(env,actor,body,platform,respond,origin){
 if(!Array.isArray(body.events)||body.events.length<1||body.events.length>MAX_BATCH)
  return respond({error:'Lote de actividad inválido'},400,origin);
 const now=Date.now(),accepted=[],rejected=[],statements=[],seen=new Set(),resolved=new Map();
 for(const event of body.events){
  if(!event||typeof event.id!=='string'||!/^[-a-z0-9]{20,80}$/i.test(event.id)||seen.has(event.id))
   return respond({error:'Identificador de actividad inválido'},400,origin);
  seen.add(event.id);
  if(!validAction(event.type,event.target)||(event.type==='audio.listen'&&(!Number.isSafeInteger(event.seconds)||event.seconds<1||event.seconds>86400||typeof event.playbackId!=='string'||!/^[-a-z0-9]{20,80}$/i.test(event.playbackId)||!Number.isSafeInteger(event.startedAt)||event.startedAt<now-MAX_AGE||event.startedAt>event.at))||!Number.isSafeInteger(event.at)||event.at<now-MAX_AGE||event.at>now+60000){rejected.push(event.id);continue;}
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(actor.actorId+':'+event.id));
  const id=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
  const key=event.type+':'+event.target;
  let result=resolved.get(key);
  if(!result){result=await resolveActivity(env,actor,event.type,event.target);resolved.set(key,result);}
  if(result.status!==200){rejected.push(event.id);continue;}
  if(event.type==='audio.listen'){
   const playbackBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(actor.actorId+':playback:'+event.playbackId));
   const playbackId=Array.from(new Uint8Array(playbackBytes),v=>v.toString(16).padStart(2,'0')).join('');
   statements.push(env.DB.prepare('INSERT INTO member_observation_events (id,actor_id,event_type,target_id,detail,occurred_at,platform,seconds) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET seconds=excluded.seconds WHERE member_observation_events.actor_id=excluded.actor_id AND member_observation_events.target_id=excluded.target_id AND member_observation_events.platform=excluded.platform AND member_observation_events.seconds<excluded.seconds')
    .bind(playbackId,actor.actorId,event.type,event.target,result.detail,Math.min(event.startedAt,now),platform,event.seconds));
  }else statements.push(env.DB.prepare('INSERT OR IGNORE INTO member_activity_events (id,actor_id,event_type,target_id,detail,occurred_at,platform) VALUES(?,?,?,?,?,?,?)')
   .bind(id,actor.actorId,event.type,event.target,result.detail,Math.min(event.at,now),platform));
  accepted.push(event.id);
 }
 if(statements.length){
  const written=await env.DB.batch(statements);
  if(written.some(row=>row.meta?.changes>0))await notifyAdminClients(env,'activity');
 }
 return respond({ok:true,accepted,rejected},200,origin);
}
export async function handleMemberActivity(request,env,url,origin,respond,verifySession){
 if(request.method!=='POST')return respond({error:'Método no permitido'},405,origin);
 const token=(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
 const actor=await verifySession(env,token);
 if(!actor)return respond({error:'No autorizado'},401,origin);
 let body;
 try{if(Number(request.headers.get('content-length')||0)>12000)return respond({error:'Lote demasiado grande'},413,origin);const raw=await request.text();if(raw.length>12000)return respond({error:'Lote demasiado grande'},413,origin);body=JSON.parse(raw);}
 catch{return respond({error:'Solicitud inválida'},400,origin);}
 const platform=request.headers.get('x-havana-platform')==='android'?'Android nativo':'iPhone PWA';
 try{
  if(body?.events!==undefined)return await batchActivity(env,actor,body,platform,respond,origin);
  const action=body?.type,target=body?.target;
  if(!validAction(action,target)||action==='audio.listen')return respond({error:'Actividad inválida'},400,origin);
  const result=await resolveActivity(env,actor,action,target);
  if(result.status!==200)return respond({error:result.error},result.status,origin);
  const now=Date.now();
  const recent=await env.DB.prepare('SELECT occurred_at FROM member_activity_events WHERE actor_id=? AND event_type=? AND target_id=? ORDER BY occurred_at DESC LIMIT 1')
   .bind(actor.actorId,action,target).first();
  if(recent&&now-Number(recent.occurred_at)<5000)return respond({ok:true,duplicate:true},200,origin);
  await env.DB.prepare('INSERT INTO member_activity_events (id,actor_id,event_type,target_id,detail,occurred_at,platform) VALUES(?,?,?,?,?,?,?)')
   .bind(crypto.randomUUID(),actor.actorId,action,target,result.detail,now,platform).run();
  await notifyAdminClients(env,'activity');
  return respond({ok:true},201,origin);
 }catch{return respond({error:'Registro de actividad no disponible'},503,origin);}
}
