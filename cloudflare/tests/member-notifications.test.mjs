import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {handleAdminAnnouncements} from '../src/modules/notices/admin-announcements.js';
import {handleAnnouncementMedia,cleanupAnnouncementMedia} from '../src/modules/notices/announcement-media.js';
import {notifyStoryOwner,notifyTeamStoryPublished,notifyTeamChatMessage,notifyChatReaction,notifyCalendarMembers,notifyTeamProfilePhoto,notifyTeamFamilyMedia,notifyRepertoireMembers,notifyGeneralRepertoireMembers,notifyBookPublished,handleMemberNotices} from '../src/modules/notices/member-notifications.js';

const FER='member:fer',NOA='member:noa',STORY='123e4567-e89b-42d3-a456-426614174000';
const ROOT='https://havana-nice-v2-dev.soloaplicaciones97.workers.dev';
function setup(){
 const raw=new DatabaseSync(':memory:');
 raw.exec('PRAGMA foreign_keys=ON');
 raw.exec('CREATE TABLE chat_members(actor_id TEXT PRIMARY KEY,display_name TEXT NOT NULL,active INTEGER NOT NULL)');
 raw.exec('CREATE TABLE member_stories(id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,expires_at INTEGER NOT NULL)');
 raw.exec('CREATE TABLE chat_messages(seq INTEGER PRIMARY KEY,sender_id TEXT NOT NULL,deleted_at TEXT)');
 raw.exec('CREATE TABLE calendar_event_recipients(event_id TEXT,actor_id TEXT)');
 raw.exec(readFileSync(new URL('../migrations/0034_member_notifications.sql',import.meta.url),'utf8'));
 raw.exec(readFileSync(new URL('../migrations/0037_calendar_member_notifications.sql',import.meta.url),'utf8'));
 raw.exec(readFileSync(new URL('../migrations/0039_member_system_notifications.sql',import.meta.url),'utf8'));
 raw.exec(readFileSync(new URL('../migrations/0040_book_member_notifications.sql',import.meta.url),'utf8'));
 raw.exec('CREATE TABLE calendar_events(id TEXT PRIMARY KEY,title TEXT)');

 raw.prepare('INSERT INTO chat_members VALUES(?,?,1)').run(FER,'Fer');
 raw.prepare('INSERT INTO chat_members VALUES(?,?,1)').run(NOA,'Noa');
 raw.prepare('INSERT INTO member_stories VALUES(?,?,?)').run(STORY,FER,Date.now()+86400000);
 const sql=(statement,params)=>({
  async first(){return raw.prepare(statement).get(...params)||null;},
  async all(){return {results:raw.prepare(statement).all(...params)};},
  async run(){return {meta:raw.prepare(statement).run(...params)};}
 });
 const DB={
  prepare:statement=>({bind:(...params)=>sql(statement,params),...sql(statement,[])}),
  async batch(statements){
   raw.exec('BEGIN IMMEDIATE');
   try{
    const results=[];
    for(const statement of statements)results.push(await statement.run());
    raw.exec('COMMIT');
    return results;
   }catch(error){raw.exec('ROLLBACK');throw error;}
  }
 };
 const env={DB};
 const identity=(env,token)=>token==='fer'?{actorId:FER,displayName:'Fer'}:
  token==='noa'?{actorId:NOA,displayName:'Noa'}:null;
 const api=async(who,path='/api/notices',body=null)=>{
  const request=new Request(ROOT+path,{
   method:body?'POST':'GET',headers:{Authorization:'Bearer '+who},
   body:body?JSON.stringify(body):undefined
  });
  return handleMemberNotices(request,env,new URL(request.url),'',identity);
 };
 return {raw,env,api};
}

test('Only the owner of a photo receives the reaction; no group-wide broadcast',async()=>{
 const {env,api}=setup();
 const actor={actorId:NOA,displayName:'Noa'};
 assert.equal(await notifyStoryOwner(env,STORY,actor,'story.reaction',{
  emoji:'❤️',dedupeKey:'story.reaction:'+STORY+':'+NOA+':❤️'
 }),true);
 const fer=await (await api('fer')).json();
 assert.equal(fer.unread,1);
 assert.equal(fer.items.length,1);
 assert.equal(fer.items[0].name,'Noa');
 assert.equal(fer.items[0].emoji,'❤️');
 const noa=await (await api('noa')).json();
 assert.equal(noa.items.length,0);
});

test('Repeated hearts are deduplicated, but fresh comments have distinct notices',async()=>{
 const {env,api}=setup();
 const actor={actorId:NOA};
 for(let i=0;i<3;i++)await notifyStoryOwner(env,STORY,actor,'story.reaction',{
  emoji:'❤️',dedupeKey:'story.reaction:'+STORY+':'+NOA+':❤️'
 });
 await notifyStoryOwner(env,STORY,actor,'story.comment',{
  preview:'¡Me encanta!',dedupeKey:'story.comment:uuid1'
 });
 await notifyStoryOwner(env,STORY,actor,'story.comment',{
  preview:'Qué genial',dedupeKey:'story.comment:uuid2'
 });
 const fer=await (await api('fer')).json();
 assert.equal(fer.unread,3);
 assert.deepEqual(new Set(fer.items.map(x=>x.kind)),new Set(['story.reaction','story.comment']));
});

test('Reading notifications is restricted by recipient identity, never caller-provided actor',async()=>{
 const {env,api}=setup();
 await notifyStoryOwner(env,STORY,{actorId:NOA},'story.voice',{preview:'Nota de voz'});
 const first=await (await api('fer')).json();
 const id=first.items[0].id;
 assert.equal((await api('','/api/notices')).status,401);
 assert.equal((await api('noa','/api/notices/read',{id})).status,200);
 assert.equal((await (await api('fer')).json()).unread,1);
 assert.equal((await api('fer','/api/notices/read',{id})).status,200);
 const after=await (await api('fer')).json();
 assert.equal(after.unread,0);
 assert.ok(after.items[0].readAt);
 assert.equal((await api('fer','/api/notices/read',{id:'invalid'})).status,400);
});

test('Own activity, expired stories and revoked recipients never create an alert',async()=>{
 const {env,raw,api}=setup();
 assert.equal(await notifyStoryOwner(env,STORY,{actorId:FER},'story.comment'),false);
 raw.prepare('UPDATE member_stories SET expires_at=1 WHERE id=?').run(STORY);
 assert.equal(await notifyStoryOwner(env,STORY,{actorId:NOA},'story.comment'),false);
 raw.prepare('UPDATE member_stories SET expires_at=? WHERE id=?').run(Date.now()+60000,STORY);
 raw.prepare('UPDATE chat_members SET active=0 WHERE actor_id=?').run(FER);
 assert.equal(await notifyStoryOwner(env,STORY,{actorId:NOA},'story.comment'),false);
 assert.equal((await (await api('noa')).json()).unread,0);
});

test('Calendar changes create private system inbox notices, never impersonating a musician',async()=>{
 const {env,raw,api}=setup();
 const change={eventId:STORY,revision:'rev-1',action:'updated',
  title:'CUERNAVACA',date:'17 octubre 2026'};
 assert.equal(await notifyCalendarMembers(env,[FER,FER,NOA],change),2);
 assert.equal(await notifyCalendarMembers(env,[FER,NOA],change),0,
  'Retrying the same committed revision must not duplicate notifications');
 const fer=await (await api('fer')).json();
 const noa=await (await api('noa')).json();
 for(const inbox of [fer,noa]){
  assert.equal(inbox.unread,1);
  assert.equal(inbox.items.length,1);
  assert.equal(inbox.items[0].kind,'calendar.event');
  assert.equal(inbox.items[0].name,'HAVANA NICE');
  assert.equal(inbox.items[0].actorId,'');
  assert.match(inbox.items[0].preview,/CUERNAVACA/);
 }
 const id=fer.items[0].id;
 assert.equal((await api('noa','/api/notices/read',{id})).status,200);
 assert.equal((await (await api('fer')).json()).unread,1,'Other recipient cannot mark this notice as read');
 await api('fer','/api/notices/read',{id});
 assert.equal((await (await api('fer')).json()).unread,0);
 raw.prepare('UPDATE chat_members SET active=0 WHERE actor_id=?').run(NOA);
 assert.equal(await notifyCalendarMembers(env,[NOA],{...change,revision:'rev-2'}),0);
 assert.equal((await (await api('fer')).json()).items.length,1);
});

test('Publishing an Android State notifies only other active teammates once',async()=>{
 const {env,raw,api}=setup();
 assert.equal(await notifyTeamStoryPublished(env,{actorId:FER},STORY,3),1);
 assert.equal(await notifyTeamStoryPublished(env,{actorId:FER},STORY,3),0);
 const noa=await (await api('noa')).json();
 const fer=await (await api('fer')).json();
 assert.equal(noa.unread,1);
 assert.equal(noa.items[0].kind,'story.created');
 assert.equal(noa.items[0].actorId,FER);
 assert.equal(noa.items[0].targetId,STORY);
 assert.match(noa.items[0].preview,/3 nuevos Estados/);
 assert.equal(fer.items.length,0);
 raw.prepare('UPDATE chat_members SET active=0 WHERE actor_id=?').run(NOA);
 assert.equal(await notifyTeamStoryPublished(env,{actorId:FER},'another-story',1),0);
});

test('New Chat message alerts the other member only, once even on network retry',async()=>{
 const {env,api}=setup();
 assert.equal(await notifyTeamChatMessage(env,FER,12,'Hola equipo'),1);
 assert.equal(await notifyTeamChatMessage(env,FER,12,'Hola equipo'),0);
 const noa=await (await api('noa')).json();
 const fer=await (await api('fer')).json();
 assert.equal(noa.unread,1);
 assert.equal(noa.items[0].kind,'chat.message');
 assert.equal(noa.items[0].preview,'Hola equipo');
 assert.equal(fer.items.length,0);
});
test('Chat emoji notifies only original sender, never self or a deleted message',async()=>{
 const {env,raw,api}=setup();
 raw.prepare('INSERT INTO chat_messages VALUES(?,?,NULL)').run(44,FER);
 assert.equal(await notifyChatReaction(env,NOA,44,'❤️'),true);
 assert.equal(await notifyChatReaction(env,NOA,44,'❤️'),false);
 assert.equal(await notifyChatReaction(env,FER,44,'😂'),false);
 const fer=await (await api('fer')).json();
 assert.equal(fer.unread,1);
 assert.equal(fer.items[0].kind,'chat.reaction');
 assert.equal(fer.items[0].emoji,'❤️');
 raw.prepare("UPDATE chat_messages SET deleted_at='2026-11-22T00:00:00Z' WHERE seq=44").run();
 assert.equal(await notifyChatReaction(env,NOA,44,'😂'),false);
});

test('Updating a profile photo alerts other members without revealing the R2 object path',async()=>{
 const {env,api}=setup();
 const privateKey='profiles/member%3Afer/secret-r2-key.jpg';
 assert.equal(await notifyTeamProfilePhoto(env,{actorId:FER},privateKey),1);
 assert.equal(await notifyTeamProfilePhoto(env,{actorId:FER},privateKey),0);
 const noa=await (await api('noa')).json();
 const fer=await (await api('fer')).json();
 assert.equal(fer.unread,0);
 assert.equal(noa.unread,1);
 assert.equal(noa.items[0].kind,'profile.photo');
 assert.ok(!JSON.stringify(noa).includes(privateKey));
 assert.match(noa.items[0].targetId,/^[a-f0-9]{64}$/);
});
test('Admin-managed Familia originals alert the whole team, including album owner, once',async()=>{
 const {env,api}=setup();
 const file='123e4567-e89b-42d3-a456-426614174099';
 assert.equal(await notifyTeamFamilyMedia(env,FER,file,'photo'),2);
 assert.equal(await notifyTeamFamilyMedia(env,FER,file,'photo'),0);
 for(const recipient of ['fer','noa']){
  const inbox=await (await api(recipient)).json();
  assert.equal(inbox.unread,1);
  assert.equal(inbox.items[0].kind,'family.media');
  assert.equal(inbox.items[0].targetId,file);
  assert.match(inbox.items[0].preview,/fotografía/);
 }
});

test('Repertoire admin edit sends actorless notification only to assigned musician',async()=>{
 const {env,raw,api}=setup();
 raw.prepare('INSERT INTO calendar_event_recipients VALUES(?,?)').run(STORY,FER);
 assert.equal(await notifyRepertoireMembers(env,STORY,'added','revision-1'),1);
 assert.equal(await notifyRepertoireMembers(env,STORY,'added','revision-1'),0);
 const owner=await (await api('fer')).json();
 const other=await (await api('noa')).json();
 assert.equal(owner.unread,1);
 assert.equal(other.unread,0);
 assert.equal(owner.items[0].kind,'repertoire.updated');
 assert.equal(owner.items[0].actorId,'');
 assert.equal(owner.items[0].name,'HAVANA NICE');
 assert.match(owner.items[0].preview,/canciones/);
 assert.equal((await api('noa','/api/notices/read',{id:owner.items[0].id})).status,200);
 assert.equal((await (await api('fer')).json()).unread,1);
 assert.equal((await api('fer','/api/notices/read',{id:owner.items[0].id})).status,200);
 assert.equal((await (await api('fer')).json()).unread,0);
 raw.prepare('UPDATE chat_members SET active=0 WHERE actor_id=?').run(FER);
 assert.equal(await notifyRepertoireMembers(env,STORY,'reordered','revision-2'),0);
});


test('A general repertoire edit creates one actorless notice for every active musician',async()=>{
 const {env,api}=setup();
 assert.equal(await notifyGeneralRepertoireMembers(env,'added','Careless Whisper','rev-a'),2);
 assert.equal(await notifyGeneralRepertoireMembers(env,'added','Careless Whisper','rev-a'),0);
 for(const who of ['fer','noa']){
  const inbox=await (await api(who)).json();
  assert.equal(inbox.unread,1);
  assert.equal(inbox.items[0].kind,'repertoire.updated');
  assert.equal(inbox.items[0].name,'HAVANA NICE');
  assert.match(inbox.items[0].preview,/Careless Whisper/);
  assert.match(inbox.items[0].preview,/repertorio general/);
 }
});
test('General BOOK 3D new pages notify only once in an upload burst and are individually readable',async()=>{
 const {env,api,raw}=setup();
 const pageA='90a0c47d-d839-4ce7-ac48-752baa000001';
 const pageB='90a0c47d-d839-4ce7-ac48-752baa000002';
 assert.equal(await notifyBookPublished(env,pageA),2);
 assert.equal(await notifyBookPublished(env,pageA),0);
 assert.equal(await notifyBookPublished(env,pageB),0,'Multiple new pages in one burst do not flood phones');
 const fer=await (await api('fer')).json();
 const noa=await (await api('noa')).json();
 for(const inbox of [fer,noa]){
  assert.equal(inbox.unread,1);
  assert.equal(inbox.items[0].kind,'book.updated');
  assert.equal(inbox.items[0].name,'HAVANA NICE');
  assert.match(inbox.items[0].preview,/BOOK 3D/);
 }
 assert.equal((await api('noa','/api/notices/read',{id:fer.items[0].id})).status,200);
 assert.equal((await (await api('fer')).json()).unread,1);
 assert.equal((await api('fer','/api/notices/read',{id:fer.items[0].id})).status,200);
 assert.equal((await (await api('fer')).json()).unread,0);
 raw.prepare('UPDATE chat_members SET active=0 WHERE actor_id=?').run(FER);
 assert.equal(await notifyBookPublished(env,'another-page'),0,'No new notice in current burst');
});

test('Admin announcements keep their own window and read state',async()=>{
 const {env,raw,api}=setup();
 raw.exec(readFileSync(new URL('../migrations/0041_admin_member_announcements.sql',import.meta.url),'utf8'));
 const admin='123e4567-e89b-42d3-a456-426614174111';
 raw.prepare("INSERT INTO admin_member_announcements (id,broadcast_id,recipient_id,kind,target_id,preview,created_at) VALUES(?,?,?,'admin.announcement','','Comunicado',?)").run(admin,admin,FER,Date.now()-100000);
 for(let j=0;j<61;j++)await notifyTeamChatMessage(env,NOA,100+j,'Mensaje '+j);
 let box=await(await api('fer')).json();
 assert.equal(box.sections.admin.items[0].id,admin);assert.equal(box.sections.admin.unread,1);
 assert.equal(box.sections.activity.items.length,60);assert.equal(box.sections.activity.unread,61);
 assert.equal(box.unread,62);
 assert.equal((await api('noa','/api/notices/read/admin',{})).status,200);
 assert.equal((await(await api('fer')).json()).sections.admin.unread,1);
 assert.equal((await api('fer','/api/notices/read/admin',{})).status,200);
 box=await(await api('fer')).json();assert.equal(box.sections.admin.unread,0);assert.equal(box.sections.activity.unread,61);
 await api('fer','/api/notices/read/activity',{});
 box=await(await api('fer')).json();assert.equal(box.unread,0);
 assert.equal((await api('','/api/notices/read/admin',{})).status,401);
});

test('Private announcement attachment upload, single-object broadcast, recipient-only grant, range and expiry',async()=>{
 const {env,raw,api}=setup();
 for(const file of ['0041_admin_member_announcements.sql','0044_admin_announcement_media.sql'])raw.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 raw.exec('CREATE TABLE chat_admin_sessions(token_hash TEXT PRIMARY KEY,expires_at INTEGER,revoked_at INTEGER,last_seen_at INTEGER)');
 const token='A'.repeat(43),now=Date.now();
 raw.prepare('INSERT INTO chat_admin_sessions VALUES(?,?,NULL,?)').run(createHash('sha256').update(token).digest('hex'),now+60000,now);
 env.V2_ADMIN_LOGIN_MODE='enabled';env.V2_ADMIN_LOGIN_SECRET='S'.repeat(48);
 const files=new Map();
 env.MEDIA_BUCKET={
  async put(key,body){const data=new Uint8Array(await new Response(body).arrayBuffer());files.set(key,data);return {size:data.length};},
  async get(key,options){const data=files.get(key);if(!data)return null;const partial=options?.range?.get('range')==='bytes=0-2';return {size:data.length,body:partial?data.slice(0,3):data,...(partial?{range:{offset:0,length:3}}:{})};},
  async delete(key){files.delete(key);}
 };
 const admin=async(path,method,body,headers={},bearer=token)=>{
  const request=new Request(ROOT+path,{method,headers:{Authorization:'Bearer '+bearer,...headers},...(body===undefined?{}:{body})});
  return handleAdminAnnouncements(request,env,new URL(request.url),'',(v,status=200)=>Response.json(v,{status}));
 };
 const path='/api/chat/admin/announcements',data=new Uint8Array([255,216,255,224,0,4,255,217]);
 assert.equal((await admin(path+'/media','PUT',data,{'content-type':'image/jpeg','content-length':'8'},'bad')).status,401);
 assert.equal((await admin(path+'/media','PUT',data,{'content-type':'image/svg+xml','content-length':'8'})).status,415);
 const up=await admin(path+'/media','PUT',data,{'content-type':'image/jpeg','content-length':'8'});
 assert.equal(up.status,201);const saved=await up.json();assert.equal(files.size,1);
 const send={message:'Foto del equipo',url:'https://example.com',recipientIds:[FER],attachmentId:saved.id};
 const publish=await admin(path,'POST',JSON.stringify(send),{'content-type':'application/json'});assert.equal(publish.status,201);
 const duplicate=await admin(path,'POST',JSON.stringify({...send,recipientIds:[NOA]}),{'content-type':'application/json'});assert.equal(duplicate.status,409);
 const fer=(await(await api('fer')).json()).sections.admin.items[0],noa=(await(await api('noa')).json()).sections.admin.items;
 assert.deepEqual(fer.attachment,{kind:'photo',mimeType:'image/jpeg',sizeBytes:8});assert.equal(noa.length,0);assert.equal(files.size,1);
 assert.equal(fer.targetId,'https://example.com/');
 const access=async(who,path,method='POST',headers={})=>{
  const request=new Request(ROOT+path,{method,headers:{Authorization:'Bearer '+who,...headers}});
  return handleAnnouncementMedia(request,env,new URL(request.url),'',async(_e,v)=>v==='fer'?{actorId:FER}:v==='noa'?{actorId:NOA}:null);
 };
 assert.equal((await access('noa','/api/notices/media/'+fer.id)).status,404);
 assert.equal((await access('','/api/notices/media/'+fer.id)).status,401);
 const grant=await access('fer','/api/notices/media/'+fer.id);assert.equal(grant.status,200);const g=await grant.json();
 assert.equal((await access('',g.url,'GET')).status,200);
 const partial=await access('',g.url,'GET',{Range:'bytes=0-2'});assert.equal(partial.status,206);assert.equal(partial.headers.get('content-range'),'bytes 0-2/8');assert.equal((await partial.arrayBuffer()).byteLength,3);
 raw.prepare('UPDATE chat_members SET active=0 WHERE actor_id=?').run(FER);
 assert.equal((await access('',g.url,'GET')).status,404);
 raw.prepare('UPDATE admin_announcement_media SET expires_at=0').run();
 await cleanupAnnouncementMedia(env);assert.equal(files.size,1,'Published original is never garbage-collected');
 raw.exec("CREATE TABLE member_push_outbox(kind TEXT,target_id TEXT,body TEXT,delivered_at INTEGER,abandoned_at INTEGER)");
 raw.prepare("INSERT INTO member_push_outbox VALUES('admin.announcement',?,'Foto del equipo',NULL,NULL)").run(saved.id);
 const history=(await(await admin(path,'GET')).json()).items;
 assert.equal(history[0].attachment.kind,'photo');
 assert.equal((await admin(path+'/'+saved.id+'/media','GET',undefined,{},'bad')).status,401);
 const original=await admin(path+'/'+saved.id+'/media','GET');assert.equal(original.status,200);assert.equal((await original.arrayBuffer()).byteLength,8);
 assert.equal((await admin(path+'/'+saved.id,'GET')).status,200);
 assert.equal((await admin(path+'/'+saved.id,'PUT',JSON.stringify({message:'Corregido',url:'javascript:alert(1)'}))).status,400);
 assert.equal((await admin(path+'/'+saved.id,'PUT',JSON.stringify({message:'Corregido',url:'https://example.org'}))).status,200);
 assert.equal(raw.prepare('SELECT preview FROM admin_member_announcements WHERE broadcast_id=?').get(saved.id).preview,'Corregido');
 assert.equal(raw.prepare('SELECT body FROM member_push_outbox WHERE target_id=?').get(saved.id).body,'Corregido');
 assert.equal((await admin(path+'/'+saved.id,'DELETE',undefined,{},'bad')).status,401);
 assert.equal((await admin(path+'/'+saved.id,'DELETE')).status,200);
 assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM admin_member_announcements WHERE broadcast_id=?').get(saved.id).n,0);
 assert.ok(raw.prepare('SELECT abandoned_at FROM member_push_outbox WHERE target_id=?').get(saved.id).abandoned_at);
 assert.equal((await admin(path+'/'+saved.id+'/media','GET')).status,404);
 assert.equal(files.size,1,'Explicit inbox removal preserves original R2 bytes');
 const at=Date.now(),ids=Array.from({length:43},()=>crypto.randomUUID()).sort().reverse();
 for(const id of ids)for(const actor of [FER,NOA])raw.prepare("INSERT INTO admin_member_announcements(id,broadcast_id,recipient_id,kind,target_id,preview,created_at) VALUES(?,?,?,'admin.announcement','','Prueba',?)").run(crypto.randomUUID(),id,actor,at);
 const firstPage=await(await admin(path,'GET')).json();
 assert.equal(firstPage.items.length,40);assert.equal(firstPage.items[0].recipients,2);
 assert.deepEqual(firstPage.items.map(x=>x.broadcast_id),ids.slice(0,40));
 const secondPage=await(await admin(path+'?cursor='+encodeURIComponent(firstPage.nextCursor),'GET')).json();
 assert.deepEqual(secondPage.items.map(x=>x.broadcast_id),ids.slice(40));
 assert.equal(secondPage.nextCursor,null);
 assert.equal((await admin(path+'?cursor=bad','GET')).status,400);
 assert.equal((await admin(path+'?cursor='+encodeURIComponent(firstPage.nextCursor),'GET',undefined,{},'bad')).status,401);
 const staged=await admin(path+'/media','PUT',data,{'content-type':'video/mp4','content-length':'8'});assert.equal(staged.status,201);
 const draft=await staged.json();raw.prepare('UPDATE admin_announcement_media SET expires_at=0 WHERE id=?').run(draft.id);
 await cleanupAnnouncementMedia(env);assert.equal(files.size,1);
});
