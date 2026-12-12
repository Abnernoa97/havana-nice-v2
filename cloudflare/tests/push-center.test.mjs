import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {recentVerifiedAndroidRelease,queueVerifiedAndroidRelease} from '../src/modules/notices/android-release-notices.js';
import {handleMemberPushApi,queueNoticePush} from '../src/modules/notices/push-center.js';
import {encryptWebPush,sendWebPush,sendFcmPush,dispatchDuePush} from '../src/modules/notices/push-delivery.js';

const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')
 .padEnd(Math.ceil(s.length/4)*4,'=')),ch=>ch.charCodeAt(0));
const token='f'.repeat(48);
const root='https://havana-nice-v2-dev.soloaplicaciones97.workers.dev';
function dbFixture(){
 const raw=new DatabaseSync(':memory:');
 raw.exec('PRAGMA foreign_keys=ON');
 raw.exec('CREATE TABLE chat_members(actor_id TEXT PRIMARY KEY,display_name TEXT,active INTEGER)');
 raw.exec('CREATE TABLE chat_sessions(actor_id TEXT,token_hash TEXT,expires_at INTEGER)');
 raw.exec('CREATE TABLE chat_single_device_owners(actor_id TEXT,token_hash TEXT)');
 raw.exec(readFileSync(new URL('../migrations/0038_member_push_center.sql',import.meta.url),'utf8'));
 raw.exec(readFileSync(new URL('../migrations/0045_android_push_version.sql',import.meta.url),'utf8'));
 const hash=createHash('sha256').update(token).digest('hex');
 raw.prepare('INSERT INTO chat_members VALUES(?,?,1)').run('member:fer','Fer');
 raw.prepare('INSERT INTO chat_sessions VALUES(?,?,?)').run('member:fer',hash,Date.now()+600000);
 raw.prepare('INSERT INTO chat_single_device_owners VALUES(?,?)').run('member:fer',hash);
 const DB={prepare(sql){const query=(args)=>({
  first:async()=>raw.prepare(sql).get(...args)||null,
  all:async()=>({results:raw.prepare(sql).all(...args)}),
  run:async()=>({meta:raw.prepare(sql).run(...args)})
 });return {bind:(...args)=>query(args),...query([])};},
 async batch(stmts){
  raw.exec('BEGIN');try{const out=[];for(const st of stmts)out.push(await st.run());
   raw.exec('COMMIT');return out;}catch(e){raw.exec('ROLLBACK');throw e;}
 }};
 const env={DB};
 const verify=async(_env,value)=>value===token?{actorId:'member:fer'}:null;
 const api=async(method,path,data,bearer=token)=>{
  const request=new Request(root+path,{method,
   headers:{Authorization:'Bearer '+bearer},body:data===undefined?undefined:JSON.stringify(data)});
  return handleMemberPushApi(request,env,new URL(request.url),'',verify);
 };
 return {raw,env,api};
}
async function browserKey(){
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const pub=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
 const auth=crypto.getRandomValues(new Uint8Array(16));
 return {pair,pub,auth,subscription:{endpoint:'https://web.push.apple.com/Qexample',
  keys:{p256dh:b64(pub),auth:b64(auth)}}};
}
test('Device registration uses only authorized musician session and rejects unsafe endpoints',async()=>{
 const {raw,env,api}=dbFixture();
 assert.equal((await api('POST','/api/push/devices',{platform:'webpush'},'bad')).status,401);
 assert.equal((await api('POST','/api/push/devices',{platform:'webpush',
  subscription:{endpoint:'https://evil.example/secret',keys:{p256dh:'a'.repeat(87),auth:'b'.repeat(22)}}})).status,400);
 const key=await browserKey();
 const sub={platform:'webpush',subscription:key.subscription};
 assert.equal((await api('POST','/api/push/devices',sub)).status,201);
 assert.equal((await api('POST','/api/push/devices',sub)).status,201);
 assert.equal((await (await api('GET','/api/push/devices')).json()).registered,1);
 const id=raw.prepare('SELECT id FROM member_push_devices').get().id;
 assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM member_push_devices').get().n,1);
 assert.ok(id);
 assert.equal((await api('DELETE','/api/push/devices',
  {platform:'webpush',endpoint:key.subscription.endpoint})).status,200);
 assert.equal((await (await api('GET','/api/push/devices')).json()).registered,0);
 raw.close();
});
test('Outbox keeps exactly one job per device and notice, no credentials or R2 paths',async()=>{
 const {raw,env,api}=dbFixture();
 const key=await browserKey();

 assert.equal((await api('POST','/api/push/devices',
  {platform:'webpush',subscription:key.subscription})).status,201);
 const event={noticeId:crypto.randomUUID(),recipientId:'member:fer',kind:'chat.message',
  targetId:'12',title:'HAVANA NICE · Chat',body:'Nuevo mensaje del equipo'};
 assert.equal(await queueNoticePush(env,event),1);
 assert.equal(await queueNoticePush(env,event),1);
 assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM member_push_outbox').get().n,1);
 assert.equal((await dispatchDuePush(env)).unconfigured,1);
 raw.prepare('DELETE FROM chat_single_device_owners').run();
 assert.equal((await dispatchDuePush(env)).unconfigured,0,'reassigned session cannot receive pending push');
 raw.close();
});
test('WebPush cryptogram uses ephemeral ECDH AES128GCM and decrypts correctly',async()=>{
 const {pair,pub,auth,subscription}=await browserKey();
 const payload={title:'HAVANA NICE',body:'Nuevo Estado',kind:'story.created',targetId:'123'};
 const encrypted=await encryptWebPush({
  p256dh:subscription.keys.p256dh,auth:subscription.keys.auth},payload);
 assert.deepEqual([...encrypted.slice(16,21)],[0,0,16,0,65]);
 const sender=encrypted.slice(21,86),salt=encrypted.slice(0,16);
 const key=await crypto.subtle.importKey('raw',sender,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=new Uint8Array(await crypto.subtle.deriveBits(
  {name:'ECDH',public:key},pair.privateKey,256));
 const hmac=async(k,msg)=>{
  const kk=await crypto.subtle.importKey('raw',k,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC',kk,msg));
 };
 const join=(...ps)=>{const n=ps.reduce((t,p)=>t+p.length,0),o=new Uint8Array(n);
  let i=0;for(const p of ps){o.set(p,i);i+=p.length;}return o;};
 const expand=async(k,info,n)=>{let out=new Uint8Array(),last=new Uint8Array(),i=1;
  while(out.length<n){last=await hmac(k,join(last,info,new Uint8Array([i++])));out=join(out,last);}
  return out.slice(0,n);
 };
 const te=new TextEncoder(),prk=await hmac(auth,shared);
 const ikm=await expand(prk,join(te.encode('WebPush: info\0'),pub,sender),32);
 const root=await hmac(salt,ikm),cek=await expand(root,te.encode('Content-Encoding: aes128gcm\0'),16);
 const nonce=await expand(root,te.encode('Content-Encoding: nonce\0'),12);
 const aes=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['decrypt']);
 const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce},
  aes,encrypted.slice(86)));
 assert.equal(plain.at(-1),2);
 assert.deepEqual(JSON.parse(new TextDecoder().decode(plain.slice(0,-1))),payload);
});
test('WebPush has real VAPID auth and FCM never sends without service credentials',async()=>{
 const key=await browserKey();
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']);
 const pub=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
 const priv=await crypto.subtle.exportKey('jwk',pair.privateKey);
 let requested=false;
 const answer=await sendWebPush({PUSH_VAPID_PUBLIC_KEY:b64(pub),
  PUSH_VAPID_PRIVATE_KEY:priv.d},{endpoint:key.subscription.endpoint,
  p256dh:key.subscription.keys.p256dh,auth_secret:key.subscription.keys.auth},
  {title:'HAVANA NICE',body:'Mensaje',kind:'chat.message',targetId:'1'},
  async(_url,req)=>{requested=true;assert.match(req.headers.Authorization,/^vapid t=/);
   assert.equal(req.headers['Content-Encoding'],'aes128gcm');
   assert.ok(req.body.length>120);return new Response(null,{status:201});});
 assert.equal(requested,true);assert.equal(answer.ok,true);
 assert.equal((await sendFcmPush({},{})).unconfigured,true);
 assert.equal((await sendWebPush({}, {endpoint:'https://attacker.test'},{})).terminal,true);
});

test('Provider readiness verifies project ID and private credential format without revealing secrets',async()=>{
 const {env,api}=dbFixture();
 let config=await (await api('GET','/api/push/config')).json();
 assert.equal(config.androidReady,false);
 assert.equal(config.webReady,false);
 env.FCM_SERVICE_ACCOUNT_JSON=JSON.stringify({
  project_id:'different-project',client_email:'firebase-adminsdk@different-project.iam.gserviceaccount.com',
  private_key:'-----BEGIN PRIVATE KEY-----test'
 });
 config=await (await api('GET','/api/push/config')).json();
 assert.equal(config.androidReady,false);
 env.FCM_SERVICE_ACCOUNT_JSON=JSON.stringify({
  project_id:'havana-nice-v2-push',client_email:'firebase-adminsdk@havana-nice-v2-push.iam.gserviceaccount.com',
  private_key:'-----BEGIN PRIVATE KEY-----test'
 });
 env.PUSH_VAPID_PUBLIC_KEY='A'.repeat(87);
 env.PUSH_VAPID_PRIVATE_KEY='B'.repeat(43);
 config=await (await api('GET','/api/push/config')).json();
 assert.equal(config.androidReady,true);
 assert.equal(config.webReady,true);
 assert.equal(config.publicKey,env.PUSH_VAPID_PUBLIC_KEY);
 assert.ok(!JSON.stringify(config).includes(env.PUSH_VAPID_PRIVATE_KEY));
 assert.ok(!JSON.stringify(config).includes('firebase-adminsdk'));
});

test('Self-test schedules a delayed private push and blocks spam and forged identities',async()=>{
 const {env,api,raw}=dbFixture();
 const browser=await browserKey();
 const enrolled=await api('POST','/api/push/devices',{
  platform:'webpush',subscription:browser.subscription
 });
 assert.equal(enrolled.status,201);
 const first=await api('POST','/api/push/test');
 assert.equal(first.status,202);
 assert.equal((await first.json()).devices,1);
 const job=raw.prepare("SELECT kind,recipient_id,delivered_at,next_attempt_at,created_at FROM member_push_outbox WHERE kind='push.test'").get();
 assert.equal(job.kind,'push.test');
 assert.equal(job.recipient_id,'member:fer');
 assert.equal(job.delivered_at,null);
 assert.ok(job.next_attempt_at-job.created_at>=14000);
 assert.equal((await api('POST','/api/push/test')).status,429);
 assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM member_push_outbox WHERE kind='push.test'").get().n,1);
 assert.equal((await api('POST','/api/push/test',undefined,'invalid')).status,401);
 raw.close();
});

test('FCM retains the private routing identifiers and adds only the public official brand image',async()=>{
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const der=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
 const pem='-----BEGIN PRIVATE KEY-----\n'+btoa(String.fromCharCode(...der))+'\n-----END PRIVATE KEY-----';
 const env={FCM_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:'test-brand',client_email:'test@example.invalid',private_key:pem})};
 const notice={id:'notice-1',kind:'calendar.event',targetId:'event-1',title:'HAVANA NICE · Calendario',body:'Nuevo evento'};
 let sent=0;
 const result=await sendFcmPush(env,{endpoint:'fake-device-only'},notice,async(url,req)=>{
  if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fake-oauth',expires_in:3600});
  assert.equal(url,'https://fcm.googleapis.com/v1/projects/test-brand/messages:send');
  const {message}=JSON.parse(req.body);sent++;
  assert.deepEqual(message.notification,{title:notice.title,body:notice.body});
  assert.deepEqual(message.data,{kind:notice.kind,targetId:notice.targetId,noticeId:notice.id});
  assert.deepEqual(message.android,{priority:'high',notification:{channel_id:'havana-team-activity',tag:notice.id,image:'https://havana-nice-v2.pages.dev/icons/havana-nice-192.png'}});
  assert.equal(message.token,'fake-device-only');
  return Response.json({name:'fake-message'});
 });
 assert.equal(result.ok,true);assert.equal(sent,1);
});

test('DEF: verified Android release queues once only for authorized outdated devices',async()=>{
 const {raw,env,api}=dbFixture(),now=Date.now();
 env.FCM_SERVICE_ACCOUNT_JSON='configured';
 const release={tag_name:'v2-android-current',draft:false,prerelease:false,assets:[{
  name:'HAVANA-NICE-V2-LATEST.apk',label:'HAVANA NICE V2 0.0.50 (code 50)',state:'uploaded',size:78_000_000,
  digest:'sha256:'+'a'.repeat(64),updated_at:new Date(now-1000).toISOString(),
  browser_download_url:'https://github.com/Abnernoa97/havana-nice-v2/releases/download/v2-android-current/HAVANA-NICE-V2-LATEST.apk'
 }]};
 const get=async()=>Response.json(release);
 assert.deepEqual(recentVerifiedAndroidRelease(release,now),{version:'0.0.50',code:50});
 assert.equal(recentVerifiedAndroidRelease({...release,draft:true},now),null);
 assert.equal(recentVerifiedAndroidRelease(release,now+86400000),null);
 for(const patch of [{label:null},{label:'HAVANA NICE V2 0.0.49 (code 49)'},{digest:null},{state:'new'},{browser_download_url:'https://evil.example/x'}])
  assert.equal(recentVerifiedAndroidRelease({...release,assets:[{...release.assets[0],...patch}]},now),null);
 const key=await browserKey();
 assert.equal((await api('POST','/api/push/devices',{platform:'webpush',subscription:key.subscription})).status,201);
 assert.equal((await api('POST','/api/push/devices',{platform:'android-fcm',token:'a'.repeat(80)})).status,201);
 assert.equal((await api('POST','/api/push/devices',{platform:'android-fcm',token:'b'.repeat(80),versionCode:50})).status,201);
 assert.equal(await queueVerifiedAndroidRelease(env,get,now),1);
 assert.equal(await queueVerifiedAndroidRelease(env,get,now),0);
 const rows=raw.prepare('SELECT q.kind,q.target_id,q.notice_id,d.platform FROM member_push_outbox q JOIN member_push_devices d ON d.id=q.device_id').all();
 assert.deepEqual(rows.map(r=>({...r})),[{kind:'app.update',target_id:'50',notice_id:'android-release:50',platform:'android-fcm'}]);
 assert.equal((await api('POST','/api/push/devices',{platform:'android-fcm',token:'a'.repeat(80),versionCode:50})).status,201);
 assert.ok(raw.prepare('SELECT abandoned_at FROM member_push_outbox').get().abandoned_at);
 raw.prepare('DELETE FROM chat_single_device_owners').run();
 release.assets[0].label='HAVANA NICE V2 0.0.51 (code 51)';
 assert.equal(await queueVerifiedAndroidRelease(env,get,now),0);
 raw.close();
});
