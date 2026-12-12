// Read-only administrator history. Use the existing actor/time indexes.
// No message content, credentials, device identifiers or media URLs.
const kinds=new Set(['all','access','module','audio','chat']);
const platforms=new Set(['all','android','iphone']);
const PAGE_SIZE=60;
export function parseMemberHistoryQuery(params){
 const kind=params.get('kind')||'all',platform=params.get('platform')||'all';
 const rawFrom=params.get('from'),rawTo=params.get('to');
 const from=rawFrom===null?0:Number(rawFrom),to=rawTo===null?Number.MAX_SAFE_INTEGER:Number(rawTo);
 const cursor=params.get('cursor')||'';
 const before=cursor.match(/^(\d{1,16}):([amo]:[a-z0-9_-]{1,80})$/i);
 if(!kinds.has(kind)||!platforms.has(platform)||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||
   from<0||to<=from||(cursor&&(!before||!Number.isSafeInteger(Number(before[1])))))return null;
 return {kind,platform,from,to,before:before?{at:Number(before[1]),id:before[2]}:null};
}
function historyStatement(db,actorId,query,source){
 const access=source==='a',observation=source==='o',prefix=source+':';
 const table=access?'chat_access_events':observation?'member_observation_events':'member_activity_events';
 const fields=access?
  "event_type,occurred_at,platform,CASE WHEN device_model='K' AND operating_system='Android 10' THEN 'Android (versión no disponible)' ELSE operating_system END AS operating_system,device_name,CASE WHEN device_model='K' THEN NULL ELSE device_model END AS device_model,'' AS detail":
  "event_type,occurred_at,platform,'' AS operating_system,'' AS device_name,NULL AS device_model,detail";
 const conditions=['actor_id=?','occurred_at>=?','occurred_at<?'];
 const args=[actorId,query.from,query.to];
 if(!access&&query.kind!=='all'){conditions.push('event_type=?');args.push(observation?(query.kind==='audio'?'audio.listen':'chat.read'):(query.kind==='audio'?'audio.play':'module.open'));}
 if(query.platform==='android'){conditions.push("platform='Android nativo'");}
 if(query.platform==='iphone'){conditions.push(access?"(platform='iPhone PWA' OR operating_system LIKE 'iOS%')":"platform='iPhone PWA'");}
 if(query.before){conditions.push("(occurred_at<? OR (occurred_at=? AND ('"+prefix+"'||id)<?))");args.push(query.before.at,query.before.at,query.before.id);}
 return db.prepare("SELECT '"+prefix+"'||id AS event_id,"+fields+(observation?",seconds":",0 AS seconds")+" FROM "+table+
  ' WHERE '+conditions.join(' AND ')+' ORDER BY occurred_at DESC,id DESC LIMIT ?').bind(...args,PAGE_SIZE+1);
}
export async function readMemberHistory(db,actorId,query){
 const includeAccess=query.kind==='all'||query.kind==='access';
 const includeActivity=query.kind==='all'||query.kind==='module'||query.kind==='audio';
 const includeObservation=query.kind==='all'||query.kind==='chat'||query.kind==='audio';
 const counts=db.prepare("SELECT COUNT(*) AS entries FROM chat_access_events WHERE actor_id=? AND event_type='login'").bind(actorId).first();
 const access=includeAccess?historyStatement(db,actorId,query,'a').all():Promise.resolve({results:[]});
 const activity=includeActivity?historyStatement(db,actorId,query,'m').all():Promise.resolve({results:[]});
 const observations=includeObservation?historyStatement(db,actorId,query,'o').all():Promise.resolve({results:[]});
 // Each summary is an existing authoritative record; a read marker is NOT a
 // message count, and its timestamp is not a full historical receipt log.
 const read=query.before?Promise.resolve(null):db.prepare('SELECT last_read_seq,updated_at FROM chat_read_receipts WHERE actor_id=?').bind(actorId).first();
 const sent=query.before?Promise.resolve(null):db.prepare('SELECT created_at FROM chat_messages WHERE sender_id=? ORDER BY seq DESC LIMIT 1').bind(actorId).first();
 const notices=query.before?Promise.resolve(null):db.prepare(
  'SELECT MAX(read_at) AS read_at FROM (SELECT MAX(read_at) AS read_at FROM member_notifications WHERE recipient_id=? UNION ALL SELECT MAX(read_at) FROM member_system_notifications WHERE recipient_id=? UNION ALL SELECT MAX(read_at) FROM admin_member_announcements WHERE recipient_id=? UNION ALL SELECT MAX(read_at) FROM calendar_member_notifications WHERE recipient_id=? UNION ALL SELECT MAX(read_at) FROM book_member_notifications WHERE recipient_id=?)'
 ).bind(actorId,actorId,actorId,actorId,actorId).first();
 const [count,a,b,o,lastRead,lastSent,lastNotice]=await Promise.all([counts,access,activity,observations,read,sent,notices]);
 const all=[...(a.results||[]),...(b.results||[]),...(o.results||[])].sort((x,y)=>y.occurred_at-x.occurred_at||
  (x.event_id===y.event_id?0:x.event_id>y.event_id?-1:1));
 const events=all.slice(0,PAGE_SIZE),last=events[events.length-1];
 return {entries:Number(count?.entries||0),events,
  nextCursor:all.length>PAGE_SIZE&&last?last.occurred_at+':'+last.event_id:null,
  ...(!query.before?{summary:{lastChatRead:lastRead?{sequence:Number(lastRead.last_read_seq),at:lastRead.updated_at}:null,
   lastChatSend:lastSent?.created_at||null,lastNoticeRead:typeof lastNotice?.read_at==='number'?lastNotice.read_at:null}}:{}),
  since:'Solo actividad registrada desde su activación; no se inventan acciones anteriores. Las lecturas de Chat son avances de la confirmación acumulada; el tiempo de audio es reproducción observada, no atención personal.'};
}
