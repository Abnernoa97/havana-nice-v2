import test from 'node:test';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {sha256Hex} from '../src/shared/crypto-helpers.js';
import assert from 'node:assert/strict';
import {adminLoginConfigured,handleAdminSessionApi,verifyAdminSession} from '../src/modules/admin/admin-auth.js';

const adminPassword='secure-admin-test-'+ 'Z'.repeat(48);
const endpoint='https://havana-nice-v2-dev.soloaplicaciones97.workers.dev';
// Execute the actual Admin SQL and schema in an isolated database, not a
// second implementation of authorization rules.
class TestD1 {
 constructor(){
  this.db=new DatabaseSync(':memory:');
  for(const name of ['0010_chat_admin_sessions.sql','0043_admin_live_sessions.sql'])
   this.db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 }
 prepare(sql){
  return {bind:(...args)=>({
   first:async()=>this.db.prepare(sql).get(...args)||null,
   run:async()=>({meta:{changes:this.db.prepare(sql).run(...args).changes}}),
   sql,args
  })};
 }
 async batch(statements){
  this.db.exec('BEGIN');
  try{
   const results=statements.map(({sql,args})=>({meta:{changes:this.db.prepare(sql).run(...args).changes}}));
   this.db.exec('COMMIT');
   return results;
  }catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 sessionCount(){return this.db.prepare('SELECT COUNT(*) AS n FROM chat_admin_sessions').get().n;}
 sessionHashes(){return this.db.prepare('SELECT token_hash FROM chat_admin_sessions').all().map(row=>row.token_hash);}
 hasSession(hash){return !!this.db.prepare('SELECT 1 FROM chat_admin_sessions WHERE token_hash=?').get(hash);}
 seedSession(hash,expires,revoked,lastSeen=Date.now()){
  this.db.prepare('INSERT INTO chat_admin_sessions(token_hash,created_at,expires_at,revoked_at,last_seen_at) VALUES(?,?,?,?,?)')
   .run(hash,Date.now(),expires,revoked,lastSeen);
 }
 seedAttempt(hash,windowStart,failures){
  this.db.prepare('INSERT INTO chat_admin_login_limits(client_hash,window_start,failures) VALUES(?,?,?)')
   .run(hash,windowStart,failures);
 }
 hasAttempt(hash){return !!this.db.prepare('SELECT 1 FROM chat_admin_login_limits WHERE client_hash=?').get(hash);}
}
const env=()=>({V2_ADMIN_LOGIN_MODE:'enabled',V2_ADMIN_LOGIN_SECRET:adminPassword,DB:new TestD1()});
const request=(method,path,body,token,ip='198.51.100.3')=>{
 const headers={'content-type':'application/json','cf-connecting-ip':ip};
 if(token)headers.authorization='Bearer '+token;
 return new Request(endpoint+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
};
async function fetchAdmin(env,method='GET',path='/api/chat/admin/auth/status',body,token,ip){
 const req=request(method,path,body,token,ip);
 const res=await handleAdminSessionApi(req,env,new URL(req.url),'',(value,status=200)=>new Response(JSON.stringify(value),{status}));
 return {status:res.status,data:await res.json()};
}

test('no administrator auth without explicit server enable flag',async()=>{
 const e=env();delete e.V2_ADMIN_LOGIN_MODE;
 assert.equal(adminLoginConfigured(e),false);
 assert.deepEqual(await fetchAdmin(e),{status:200,data:{enabled:false}});
 const attempt=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword});
 assert.equal(attempt.status,503);
 assert.equal(e.DB.sessionCount(),0);
});
test('human-chosen Administrator password accepts eight characters without disabling login',async()=>{
 const e=env();e.V2_ADMIN_LOGIN_SECRET='Short8!x';
 assert.equal(adminLoginConfigured(e),true);
 assert.deepEqual(await fetchAdmin(e),{status:200,data:{enabled:true}});
 const logged=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:'Short8!x'});
 assert.equal(logged.status,200);
 assert.equal(logged.data.role,'chat-admin');
 assert.ok(logged.data.token.length>=40,'Bearer tokens stay high entropy');
 assert.notEqual(logged.data.token,'Short8!x');
 assert.equal((await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:'incorrect'})).status,401);
});
test('administrator secret shorter than eight stays disabled for security',async()=>{
 const e=env();e.V2_ADMIN_LOGIN_SECRET='1234567';
 assert.equal(adminLoginConfigured(e),false);
 assert.deepEqual(await fetchAdmin(e),{status:200,data:{enabled:false}});
 assert.equal((await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:'1234567'})).status,503);
});
test('a musician name or token is not an administrator credential',async()=>{
 const e=env();
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,'member:noa'),e),false);
 const bad=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:'Noa'});
 assert.equal(bad.status,401);
 assert.equal(e.DB.sessionCount(),0);
});
test('authentication creates an expiring D1-backed admin token, revocable by logout',async()=>{
 const e=env();
 assert.equal((await fetchAdmin(e)).data.enabled,true);
 const signed=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword});
 assert.equal(signed.status,200);
 assert.equal(signed.data.role,'chat-admin');
 assert.ok(signed.data.token.length>=40);
 assert.notEqual(signed.data.token,adminPassword);
 assert.equal(e.DB.sessionCount(),1);
 assert.ok(!e.DB.sessionHashes().includes(signed.data.token),'Only hashed tokens live in DB');
 const token=signed.data.token;
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,token),e),true);
 assert.equal((await fetchAdmin(e,'GET','/api/chat/admin/auth/session',undefined,token)).status,200);
 assert.equal((await fetchAdmin(e,'DELETE','/api/chat/admin/auth/session',undefined,token)).status,200);
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,token),e),false);
 assert.equal((await fetchAdmin(e,'GET','/api/chat/admin/auth/session',undefined,token)).status,401);
});
test('successful Admin login prunes only expired/revoked Admin credentials and stale attempts',async()=>{
 const e=env(),now=Date.now();
 e.DB.seedSession('expired-session',now-1000,null,now);
 e.DB.seedSession('revoked-session',now+100000,now-100,now);
 e.DB.seedSession('valid-other-session',now+100000,null,now);
 e.DB.seedSession('dormant-session',now+100000,null,now-180000);
 e.DB.seedAttempt('old-limit',now-48*60*60*1000,2);
 e.DB.seedAttempt('recent-limit',now-60*1000,1);
 const logged=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword});
 assert.equal(logged.status,200);
 assert.equal(e.DB.hasSession('expired-session'),false);
 assert.equal(e.DB.hasSession('revoked-session'),false);
 assert.equal(e.DB.hasSession('dormant-session'),false);
 assert.equal(e.DB.hasSession('valid-other-session'),true);
 assert.equal(e.DB.sessionCount(),2,'retain previous live Admin and newly issued session');
 assert.equal(e.DB.hasAttempt('old-limit'),false);
 assert.equal(e.DB.hasAttempt('recent-limit'),true);
});

test('a temporary D1 housekeeping failure cannot block a valid Administrator login',async()=>{
 const e=env(),original=e.DB.batch.bind(e.DB);
 e.DB.batch=async()=>{throw Error('temporary D1 maintenance error');};
 const signed=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword});
 assert.equal(signed.status,200);
 assert.equal(signed.data.role,'chat-admin');
 assert.equal(e.DB.sessionCount(),1);
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,signed.data.token),e),true);
 e.DB.batch=original;
});

test('Admin heartbeat refreshes only a live session and idle or expired credentials stay unauthorized',async()=>{
 const e=env();
 const signed=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword});
 assert.equal(signed.status,200);
 const token=signed.data.token,hash=await sha256Hex(token);
 const update=e.DB.db.prepare('UPDATE chat_admin_sessions SET last_seen_at=? WHERE token_hash=?');
 const before=Date.now()-60000;
 update.run(before,hash);
 assert.equal((await fetchAdmin(e,'POST','/api/chat/admin/auth/heartbeat',undefined,token)).status,200);
 const row=e.DB.db.prepare('SELECT last_seen_at FROM chat_admin_sessions WHERE token_hash=?').get(hash);
 assert.ok(row.last_seen_at>before);
 update.run(Date.now()-180000,hash);
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,token),e),false);
 assert.equal((await fetchAdmin(e,'POST','/api/chat/admin/auth/heartbeat',undefined,token)).status,401);
 const second=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword});
 assert.equal(second.status,200);
 e.DB.db.prepare('UPDATE chat_admin_sessions SET expires_at=? WHERE token_hash=?')
  .run(Date.now()-1000,await sha256Hex(second.data.token));
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,second.data.token),e),false);
 assert.equal((await fetchAdmin(e,'POST','/api/chat/admin/auth/heartbeat',undefined,second.data.token)).status,401);
});

test('five incorrect logins limit a single device but do not block another IP',async()=>{
 const e=env();
 for(let i=0;i<5;i++){
  const r=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:'incorrect'},
   undefined,'203.0.113.5');
  assert.equal(r.status,401);
 }
 const locked=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword},
   undefined,'203.0.113.5');
 assert.equal(locked.status,429);
 const different=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword},
   undefined,'203.0.113.8');
 assert.equal(different.status,200);
});

// S01/P04: member Chat sessions cannot subscribe to privileged admin changes.
import {adminSocketToken,adminTokenRequest,notifyAdminClients} from '../src/modules/admin/admin-realtime.js';
test('admin realtime subprotocol requires the independent administrator token and never URL parameters',()=>{
 const req=(protocol)=>new Request(endpoint+'/ws/admin',{headers:{'sec-websocket-protocol':protocol}});
 assert.equal(adminSocketToken(req('havana-v2-admin, admin.'+'a'.repeat(43))),'a'.repeat(43));
 assert.equal(adminSocketToken(req('havana-v2, session.'+'a'.repeat(43))),'');
 assert.equal(adminSocketToken(req('admin.'+'a'.repeat(43))),'');
 assert.equal(adminTokenRequest('a'.repeat(43)).headers.get('authorization'),'Bearer '+'a'.repeat(43));
});
test('admin invalidation sends topics only through private Durable Object binding',async()=>{
 const urls=[],events=[];
 const e={CHAT_ROOMS:{idFromName:n=>{assert.equal(n,'main-chat-v2');return n;},get:()=>({fetch:async(url,req)=>{urls.push(url);events.push(JSON.parse(req.body));return Response.json({ok:true});}})}};
 await notifyAdminClients(e,'members');
 await notifyAdminClients(e,'sensitive-musician-data');
 assert.deepEqual(events,[{topic:'members'}]);
 assert.deepEqual(urls,['https://internal/admin-invalidate']);
});
test('Worker rechecks admin sessions for WebSocket; DO keeps admin sockets out of Chat roster',()=>{
 const fs=(p)=>readFileSync(new URL(p,import.meta.url),'utf8');
 const worker=fs('../src/index.ts');
 assert.match(worker,/url\.pathname === '\/ws\/admin'/);
 assert.match(worker,/verifyAdminSession\(adminTokenRequest\(token\),env\)/);
 const room=fs('../src/modules/chat/chat-room.ts');
 assert.match(room,/verifyAdminSession\(adminTokenRequest\(token\),this\.env\)/);
 assert.match(room,/this\.adminSockets = new Map/);
 assert.match(room,/this\.members\.set\(server, \{actorId/);
});

test('Administrator can review and close ONLY other active sessions',async()=>{
 const e=env();
 const tokens=[];
 for(let i=0;i<3;i++){
   const signIn=await fetchAdmin(e,'POST','/api/chat/admin/auth/session',{password:adminPassword},
     undefined,'192.0.2.'+(10+i));
   assert.equal(signIn.status,200);
   tokens.push(signIn.data.token);
 }
 assert.equal(e.DB.sessionCount(),3);
 const anonymous=await fetchAdmin(e,'GET','/api/chat/admin/auth/sessions');
 assert.equal(anonymous.status,401);
 const current=tokens[1];
 assert.deepEqual(await fetchAdmin(e,'GET','/api/chat/admin/auth/sessions',undefined,current),
   {status:200,data:{others:2}});
 const rejected=await fetchAdmin(e,'POST','/api/chat/admin/auth/revoke-others');
 assert.equal(rejected.status,401);
 const revoked=await fetchAdmin(e,'POST','/api/chat/admin/auth/revoke-others',undefined,current);
 assert.equal(revoked.status,200);
 assert.deepEqual(revoked.data,{ok:true,revoked:2});
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,current),e),true);
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,tokens[0]),e),false);
 assert.equal(await verifyAdminSession(request('GET','/x',undefined,tokens[2]),e),false);
 assert.deepEqual(await fetchAdmin(e,'GET','/api/chat/admin/auth/sessions',undefined,current),
   {status:200,data:{others:0}});
 const repeat=await fetchAdmin(e,'POST','/api/chat/admin/auth/revoke-others',undefined,current);
 assert.equal(repeat.status,200);
 assert.equal(repeat.data.revoked,0);
});
