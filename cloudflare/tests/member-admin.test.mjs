import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdminMemberManagement,readMemberDevice,recordMemberEvent} from '../src/modules/admin/member-admin.js';

const BASE='https://havana-nice-v2-dev.soloaplicaciones97.workers.dev';
const token='Q'.repeat(43),actor='member:orly';
const digest=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))]
  .map(x=>x.toString(16).padStart(2,'0')).join('');
class FakeDB{
 constructor(){this.members=new Map([[actor,{actor_id:actor,display_name:'Orly'}]]);this.statements=[];this.sessionHash='';this.revoked=false;}
 prepare(sql){
  return {bind:(...args)=>({
    first:async()=>{
      if(sql.startsWith('SELECT expires_at,revoked_at'))return args[0]===this.sessionHash?{expires_at:Date.now()+60_000,last_seen_at:Date.now(),revoked_at:this.revoked?Date.now():null}:null;
      if(sql.startsWith('SELECT actor_id,display_name FROM chat_members'))return this.members.get(args[0])||null;
      if(sql.startsWith('SELECT actor_id FROM chat_members'))return this.members.get(args[0])||null;
      if(sql.startsWith('SELECT COUNT(*) AS entries'))return {entries:2};
      if(sql.startsWith('SELECT last_read_seq,updated_at'))return {last_read_seq:42,updated_at:'2026-12-12T10:00:00.000Z'};
      if(sql.startsWith('SELECT created_at FROM chat_messages'))return null;
      if(sql.startsWith('SELECT MAX(read_at) AS read_at FROM ('))return {read_at:null};
      if(sql.includes('AS historyEvents'))return {sessions:2,messages:3,reactions:1,receipts:1,historyEvents:4,chatMedia:2,familyMedia:1,pendingUploads:0,calendarAssignments:1};
      if(sql.startsWith('SELECT COUNT(*) AS remaining FROM r2_member_delete_queue'))return {remaining:0};

      throw Error('Unexpected first: '+sql);
    },
    all:async()=>{
      if(sql.includes('AS event_id,')&&sql.includes('ORDER BY occurred_at DESC,id DESC LIMIT ?'))return {results:this.historyRows?.filter(row=>row.event_id.startsWith(sql.startsWith("SELECT 'a:'")?'a:':sql.startsWith("SELECT 'o:'")?'o:':'m:')).filter(row=>args.length<6||row.occurred_at<args[args.length-4]||(row.occurred_at===args[args.length-3]&&row.event_id<args[args.length-2])).slice(0,args[args.length-1])||[]};
      throw Error('Unexpected all: '+sql);
    },
    run:async()=>{
      if(sql.startsWith('INSERT INTO chat_access_events')&&!this.members.has(args[8]))return {meta:{changes:0}};
      this.statements.push({sql,args});return {meta:{changes:1}};
    },
    sql,args
  })};
 }
 async batch(queries){
   return queries.map(({sql,args})=>{
     this.statements.push({sql,args});
     if(sql.startsWith('DELETE FROM chat_members'))this.members.delete(args[0]);
     return {meta:{changes:1}};
   });
 }
}
async function env(){
 const DB=new FakeDB();
 DB.sessionHash=await digest(token);
 const events=[];
 return {DB,events,V2_ADMIN_LOGIN_MODE:'enabled',V2_ADMIN_LOGIN_SECRET:'S'.repeat(48),
 CHAT_ROOMS:{idFromName:x=>x,get:()=>({fetch:async(path,options)=>{events.push({path,body:options?.body});return Response.json({ok:true});}})}};
}
const handler=async(e,method,path,body,authorized=true)=>{
 const req=new Request(BASE+path,{method,
  headers:{...(authorized?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},
  body:body?JSON.stringify(body):undefined});
 const result=await handleAdminMemberManagement(req,e,new URL(req.url),'', (body,status=200)=>Response.json(body,{status}),'main-chat-v2');
 return {status:result.status,body:await result.json()};
};
test('access history extracts only grounded UA device data',()=>{
 const samsung=readMemberDevice(new Request(BASE,{headers:{origin:'https://havana-nice-v2-dev.pages.dev',
  'user-agent':'Mozilla/5.0 (Linux; Android 14; SM-S928B Build/UP1A) AppleWebKit/537.36'}}));
 assert.match(samsung.operatingSystem,/Android 14/);
 assert.equal(samsung.deviceName,'Teléfono Android');
 assert.equal(samsung.model,'SM-S928B');
 assert.equal(samsung.platform,'PWA');
 const iphone=readMemberDevice(new Request(BASE,{headers:{'user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15'}}));
 assert.equal(iphone.deviceName,'iPhone');
 assert.equal(iphone.model,null);
 assert.match(iphone.operatingSystem,/iOS 17\.5/);
});
test('successful named login writes a date-bearing record without raw UA or IP',async()=>{
 const e=await env();
 const request=new Request(BASE,{headers:{'user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'}});
 await recordMemberEvent(e,actor,'login',request);
 assert.equal(e.DB.statements.length,1);
 const item=e.DB.statements[0];
 assert.match(item.sql,/INSERT INTO chat_access_events/);
 assert.match(item.sql,/WHERE EXISTS \(SELECT 1 FROM chat_members/);
 assert.equal(item.args[1],actor);assert.equal(item.args[2],'login');
 assert.equal(typeof item.args[3],'number');
 assert.equal(item.args[7],null);
});
test('anonymous clients cannot read or delete member history',async()=>{
 const e=await env();
 const a=await handler(e,'GET','/api/chat/admin/member-history?actorId=member%3Aorly',null,false);
 const b=await handler(e,'POST','/api/chat/admin/remove-member',{actorId:actor,confirmName:'Orly'},false);
 assert.equal(a.status,401);assert.equal(b.status,401);
 assert.equal(e.DB.members.size,1);assert.equal(e.DB.statements.length,0);
});
test('history reflects actual database entry count, never invented metadata',async()=>{
 const e=await env();
 const r=await handler(e,'GET','/api/chat/admin/member-history?actorId=member%3Aorly');
 assert.equal(r.status,200);assert.equal(r.body.entries,2);
 assert.deepEqual(r.body.events,[]);
 assert.match(r.body.since,/no se inventan/);
});
test('permanent deletion requires the exact target member name',async()=>{
 const e=await env();
 const r=await handler(e,'POST','/api/chat/admin/remove-member',{actorId:actor,confirmName:'Andy'});
 assert.equal(r.status,409);assert.equal(e.DB.members.size,1);assert.equal(e.DB.statements.length,0);
});
test('atomic permanent deletion clears all musician-owned D1 tables then expels Chat sockets',async()=>{
 const e=await env();
 const result=await handler(e,'POST','/api/chat/admin/remove-member',{actorId:actor,confirmName:'Orly'});
 assert.equal(result.status,200);assert.equal(result.body.deleted,true);
 assert.equal(e.DB.members.size,0);
 const queries=e.DB.statements.map(x=>x.sql).join('\n');
 for(const term of ['INSERT OR IGNORE INTO r2_member_delete_queue','DELETE FROM chat_media_objects WHERE sender_id',
  'DELETE FROM family_media WHERE actor_id','DELETE FROM family_upload_sessions WHERE actor_id',
  'UPDATE chat_messages SET reply_to_seq=NULL','DELETE FROM chat_reactions WHERE message_seq',
  'DELETE FROM chat_reactions WHERE actor_id','DELETE FROM chat_messages WHERE sender_id',
  'DELETE FROM chat_read_receipts','DELETE FROM chat_sessions',
  'DELETE FROM chat_access_events','DELETE FROM chat_members']){
   assert.ok(queries.includes(term),'Missing cleanup '+term);
 }
 assert.deepEqual(e.events.map(x=>new URL(x.path).pathname),['/member-removed','/admin-invalidate']);
 assert.equal(JSON.parse(e.events[0].body).actorId,actor);
});

test('member data removal queues Chat and Familia originals/posters before the FK-bound musician row',async()=>{
 const e=await env();
 const result=await handler(e,'POST','/api/chat/admin/remove-member',{actorId:actor,confirmName:'Orly'});
 assert.equal(result.status,200);
 const sql=e.DB.statements.map(x=>x.sql);
 const firstMemberDelete=sql.findIndex(x=>x.startsWith('DELETE FROM chat_members'));
 const chatMediaDelete=sql.findIndex(x=>x.startsWith('DELETE FROM chat_media_objects'));
 const enqueue=sql.filter(x=>x.startsWith('INSERT OR IGNORE INTO r2_member_delete_queue'));
 assert.equal(enqueue.length,8,'Chat, Familia, Profile, Stories and story voice files queued atomically');
 assert.ok(sql.some(x=>x.includes('FROM member_stories WHERE actor_id=?')),'Story photos must be queued before a musician is deleted');
 assert.ok(sql.some(x=>x.includes('FROM member_story_comments c')),'Voice replies must be queued before musician deletion');
 assert.ok(chatMediaDelete>0 && chatMediaDelete<firstMemberDelete,'resolve Chat media FK before deleting a musician');
 assert.ok(sql.some(x=>x.includes("object_key||'.poster.jpg'")),'queue video covers before member deletion');
 assert.ok(sql.findIndex(x=>x.startsWith('DELETE FROM family_media'))<firstMemberDelete);
 assert.equal(e.DB.members.size,0);
});

test('confirmed member removal stays successful when Durable Object notifications fail',async()=>{
 const e=await env();
 e.CHAT_ROOMS.get=()=>({fetch:async()=>{throw new Error('Realtime temporarily unavailable');}});
 const result=await handler(e,'POST','/api/chat/admin/remove-member',{actorId:actor,confirmName:'Orly'});
 assert.equal(result.status,200);
 assert.equal(result.body.deleted,true);
 assert.equal(e.DB.members.size,0,'D1 deletion is authoritative and cannot be undone by notification outage');
});

test('revoked Administrator credentials cannot read member history or delete an account',async()=>{
 const e=await env();
 e.DB.revoked=true;
 const history=await handler(e,'GET','/api/chat/admin/member-history?actorId='+encodeURIComponent(actor));
 const deletion=await handler(e,'POST','/api/chat/admin/remove-member',{actorId:actor,confirmName:'Orly'});
 assert.equal(history.status,401);
 assert.equal(deletion.status,401);
 assert.equal(e.DB.members.size,1);
 assert.equal(e.DB.statements.length,0);
});

test('after account deletion, stale device event writes cannot recreate its history',async()=>{
 const e=await env();
 const result=await handler(e,'POST','/api/chat/admin/remove-member',{actorId:actor,confirmName:'Orly'});
 assert.equal(result.status,200);
 const before=e.DB.statements.length;
 await recordMemberEvent(e,actor,'connect',new Request(BASE));
 await recordMemberEvent(e,actor,'disconnect',new Request(BASE));
 assert.equal(e.DB.statements.length,before,'No activity may resurrect a deleted member history');
 const history=await handler(e,'GET','/api/chat/admin/member-history?actorId='+encodeURIComponent(actor));
 const retry=await handler(e,'POST','/api/chat/admin/remove-member',{actorId:actor,confirmName:'Orly'});
 assert.equal(history.status,404);
 assert.equal(retry.status,404);
});

test('access history does not fabricate device model when identification is unavailable',()=>{
 const req=new Request(BASE,{headers:{'user-agent':'Mozilla/5.0 Chrome/131.0.0.0'}});
 const meta=readMemberDevice(req);
 assert.equal(meta.operatingSystem,'No identificado');
 assert.equal(meta.deviceName,'Dispositivo no identificado');
 assert.equal(meta.model,null);
 assert.equal(meta.platform,'Cliente no identificado');
});

test('reduced Chromium Android UA does not report false OS version or model',()=>{
 const reduced=readMemberDevice(new Request(BASE,{headers:{
  'user-agent':'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36',
  origin:'https://havana-nice-v2-dev.pages.dev'
 }}));
 assert.equal(reduced.operatingSystem,'Android (versión no disponible)');
 assert.equal(reduced.model,null);
 assert.equal(reduced.deviceName,'Teléfono Android');
});

test('member delete preview requires Admin auth and never mutates data',async()=>{
 const e=await env();
 const path='/api/chat/admin/member-delete-preview?actorId='+encodeURIComponent(actor);
 const denied=await handler(e,'GET',path,null,false);
 assert.equal(denied.status,401);
 const result=await handler(e,'GET',path);
 assert.equal(result.status,200);
 assert.equal(result.body.displayName,'Orly');
 assert.equal(result.body.canDelete,true);
 assert.deepEqual(result.body.counts,{
  sessions:2,messages:3,reactions:1,receipts:1,historyEvents:4,
  chatMedia:2,familyMedia:1,pendingUploads:0,calendarAssignments:1
 });
 assert.equal(e.DB.statements.length,0);
 assert.equal(e.DB.members.size,1);
});

test('member deletion preview rejects invalid or absent members',async()=>{
 const e=await env();
 const invalid=await handler(e,'GET','/api/chat/admin/member-delete-preview?actorId=bad');
 const missing=await handler(e,'GET','/api/chat/admin/member-delete-preview?actorId=member%3Aabsent');
 assert.equal(invalid.status,400);
 assert.equal(missing.status,404);
 assert.equal(e.DB.statements.length,0);
});


test('member history supports bounded stable cursors, validated filters and real last read marker',async()=>{
 const e=await env();
 e.DB.historyRows=Array.from({length:61},(_,i)=>({event_id:'a:'+String(100-i),event_type:'login',occurred_at:100000-i,platform:'Android nativo',operating_system:'',device_name:'',device_model:null,detail:''}));
 const url='/api/chat/admin/member-history?actorId='+encodeURIComponent(actor);
 const page=await handler(e,'GET',url);
 assert.equal(page.status,200);assert.equal(page.body.events.length,60);
 assert.equal(page.body.summary.lastChatRead.sequence,42);
 assert.ok(page.body.nextCursor);
 const next=await handler(e,'GET',url+'&cursor='+encodeURIComponent(page.body.nextCursor));
 assert.equal(next.status,200);assert.equal(next.body.events.length,1);
 assert.equal(next.body.events[0].event_id,'a:40');
 assert.equal(next.body.nextCursor,null);
 assert.equal(next.body.summary,undefined);
 assert.equal((await handler(e,'GET',url+'&kind=unknown')).status,400);
 assert.equal((await handler(e,'GET',url+'&from=20&to=10')).status,400);
 assert.equal((await handler(e,'GET',url+'&cursor=bad')).status,400);
});


test('member activity resolves assigned calendar and album metadata from authorized server records',async()=>{
 const {handleMemberActivity}=await import('../src/modules/admin/member-activity.js');
 const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',writes=[];let allowed=true;
 const DB={prepare:sql=>({bind:(...args)=>({first:async()=>{
  if(sql.includes('JOIN calendar_event_recipients'))return allowed&&args[0]===id&&args[1]===actor?{title:'Ensayo'}:null;
  if(sql.includes('FROM member_stories'))return args[0]===id?{display_name:'Fer'}:null;
  if(sql.includes('FROM chat_members'))return args[0]===actor?{display_name:'Orly'}:null;
  if(sql.startsWith('SELECT occurred_at'))return null;throw Error(sql);
 },run:async()=>{writes.push(args);return {};}})})};
 const log=async(target,auth=true)=>{const req=new Request(BASE+'/api/member/activity',{method:'POST',body:JSON.stringify({type:'module.open',target})});const res=await handleMemberActivity(req,{DB},new URL(req.url),'',(body,status=200)=>Response.json(body,{status}),async()=>auth?{actorId:actor}:null);return res.status;};
 assert.equal(await log('calendar.event:'+id),201);assert.equal(writes[0][4],'calendar.event:Ensayo');
 allowed=false;assert.equal(await log('calendar.event:'+id),404);
 assert.equal(await log('story.view:'+id),201);assert.equal(writes[1][4],'story.view:Fer');
 assert.equal(await log('family.album:'+actor),201);assert.equal(writes[2][4],'family.album:Orly');
 assert.equal(await log('book'),201);assert.equal(await log('profile',false),401);assert.equal(await log('arbitrary text'),400);
 assert.equal(writes.length,4);
});


test('activity batches authenticate once, validate size and preserve stable actor-bound event ids on retry',async()=>{
 const {handleMemberActivity}=await import('../src/modules/admin/member-activity.js');
 let checks=0;const rows=new Map();let batchCalls=0;
 const DB={prepare:sql=>({bind:(...args)=>({sql,args})}),batch:async statements=>{batchCalls++;return statements.map(s=>{assert.match(s.sql,/INSERT OR IGNORE/);const fresh=!rows.has(s.args[0]);rows.set(s.args[0],s.args);return {meta:{changes:fresh?1:0}};});}};
 const event={id:'client-activity-abcdefgh123456',type:'module.open',target:'chat',at:Date.now()-1000};
 const send=async events=>{const req=new Request(BASE+'/api/member/activity',{method:'POST',body:JSON.stringify({events})});const res=await handleMemberActivity(req,{DB},new URL(req.url),'',(body,status=200)=>Response.json(body,{status}),async()=>{checks++;return {actorId:actor};});return {status:res.status,body:await res.json()};};
 const first=await send([event]);assert.equal(first.status,200);assert.deepEqual(first.body.accepted,[event.id]);
 const retry=await send([event]);assert.deepEqual(retry.body.accepted,[event.id]);assert.equal(rows.size,1);assert.equal(batchCalls,2);assert.equal(checks,2);
 assert.equal([...rows.values()][0][5],event.at);
 assert.equal((await send(Array(17).fill(event))).status,400);
 assert.equal((await send([event,event])).status,400);
});


test('extended history has independent chat read and audio playback observations',async()=>{
 const e=await env();
 e.DB.historyRows=[
  {event_id:'o:receipt',event_type:'chat.read',occurred_at:300000,detail:'42',platform:'',seconds:0},
  {event_id:'o:playback',event_type:'audio.listen',occurred_at:200000,detail:'Canción',platform:'Android nativo',seconds:30}
 ];
 const r=await handler(e,'GET','/api/chat/admin/member-history?actorId='+encodeURIComponent(actor));
 assert.equal(r.status,200);assert.equal(r.body.events.length,2);
 assert.equal(r.body.events[0].event_type,'chat.read');assert.equal(r.body.events[1].seconds,30);
});


test('additive history migration records only real advances, keeps original receipts, and cascades observations',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {readFileSync}=await import('node:fs');
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 db.exec("CREATE TABLE chat_members(actor_id TEXT PRIMARY KEY,active INTEGER);CREATE TABLE chat_read_receipts(actor_id TEXT PRIMARY KEY,display_name TEXT,last_read_seq INTEGER,updated_at TEXT);CREATE TABLE admin_member_announcements(id TEXT PRIMARY KEY,created_at INTEGER,broadcast_id TEXT,recipient_id TEXT);");
 db.prepare("INSERT INTO chat_members VALUES(?,1)").run(actor);
 db.prepare("INSERT INTO chat_read_receipts VALUES(?,'Orly',5,?)").run(actor,'2026-12-12T10:00:00.000Z');
 db.exec(readFileSync(new URL('../migrations/0046_member_observation_events.sql',import.meta.url),'utf8'));
 const count=()=>db.prepare('SELECT COUNT(*) AS total FROM member_observation_events').get().total;
 assert.equal(count(),0,'Migration never fabricates historical observations');
 const advance=db.prepare('UPDATE chat_read_receipts SET last_read_seq=MAX(last_read_seq,?),updated_at=? WHERE actor_id=?');
 advance.run(5,'2026-12-12T11:00:00.000Z',actor);assert.equal(count(),0);
 advance.run(12,'2026-12-12T11:00:01.123Z',actor);assert.equal(count(),1);
 advance.run(11,'2026-12-12T11:00:02.000Z',actor);assert.equal(count(),1);
 assert.equal(db.prepare('SELECT detail FROM member_observation_events').get().detail,'12');
 assert.equal(db.prepare('SELECT last_read_seq FROM chat_read_receipts').get().last_read_seq,12);
 db.prepare('DELETE FROM chat_members WHERE actor_id=?').run(actor);assert.equal(count(),0);
 db.close();
});
