import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ui=read('../src/app/AdminApp.tsx');
const directory=read('../src/features/admin/AdminMemberDirectory.tsx');
const accessController=read('../src/features/admin/AdminChatAccess.tsx');
const heartbeat=read('../src/features/admin/useAdminHeartbeat.ts');
const realtimeOwner=read('../src/features/admin/useAdminRealtime.ts');
const memberOperations=read('../src/features/admin/useAdminMemberOperations.ts');
const readAdminAccess=()=>[accessController,heartbeat,realtimeOwner,memberOperations].join('\n');
const panel=readAdminAccess()+'\n'+directory;
const api=read('../src/services/admin-api.ts');
const backend=read('../../../cloudflare/src/index.ts');
const pwaController=read('../src/features/chat/usePwaChatController.ts');
const pwaAccess=read('../src/features/chat/PwaMemberAccessPanel.tsx');
const nativeController=read('../../android/features/chat/useNativeChatController.ts');
const adminAuth=read('../../../cloudflare/src/modules/admin/admin-auth.js');
const memberAdmin=read('../../../cloudflare/src/modules/admin/member-admin.js');

test('Admin musician roster ignores stale fetches after deletes, additions, or logout',()=>{
 const access=readAdminAccess();
 assert.match(access,/const rosterRequest=useRef\(0\)/);
 assert.match(access,/const request=\+\+rosterRequest\.current/);
 assert.match(access,/if\(request!==rosterRequest\.current\)return/);
 assert.match(access,/const result=await adminRemoveMember\(session\.token,person\.actor_id,person\.display_name\);[\s\S]*?rosterRequest\.current\+\+;[\s\S]*?setMembers\(previous=>previous\.filter/);
 assert.match(access,/const result=await adminCreateMember\(session\.token,name\.trim\(\)\);\s*rosterRequest\.current\+\+;/);
 assert.match(access,/async function logout\(\)[\s\S]*?const token=session\.token;\s*rosterRequest\.current\+\+;/);
 assert.deepEqual(access.match(/(?:window\.)?setInterval\([^;\n]+/g),['window.setInterval(pulse,25000)']);
});
test('single installable Administrator PWA, separate from Chat',()=>{
 assert.match(read('../admin.html'),/id="admin-root"/);
 assert.match(read('../vite.config.ts'),/admin\.html/);
 assert.doesNotMatch(read('../src/app/admin-main.tsx'),/from '\.\/App'/);
 const manifest=JSON.parse(read('../public/admin.webmanifest'));
 assert.equal(manifest.start_url,'/admin.html');
 assert.equal(manifest.id,'/havana-nice-v2-administrador');
 assert.equal(manifest.display,'standalone');
});
test('PWA admin network-only HTML and safe automatic refresh',()=>{
 const sw=read('../public/sw.js');
 const main=read('../src/app/admin-main.tsx');
 assert.match(sw,/navigation && path === '\/admin\.html'\) return/);
 assert.match(main,/fetch\('\/admin\.html',\{cache:'no-store'\}\)/);
 assert.match(main,/serviceWorker\.register\('\/sw\.js'/);
});
test('Admin home exposes all eight active modules through one persistent authenticated controller',()=>{
 for(const [id,label] of [['access','Acceso a músicos'],['chat','Chat'],['repertoire','Repertorio'],['calendar','Calendario'],['family','Familia'],['audio','Audio'],['notices','Notificaciones'],['memory','Resumen de memoria']]){
  assert.ok(ui.includes("id:'"+id+"',name:'"+label+"'"));
  if(id!=='access')assert.ok(panel.includes("section==='"+id+"'"));
 }
 assert.match(ui,/useState<Tab>\('home'\)/);
 assert.match(ui,/<div hidden=\{tab==='home'\} className="hn-admin-auth-workspace">/);
 assert.match(ui,/<AdminChatAccess section=\{tab==='home'\?'access':tab\} onOpenAccess=\{\(\)=>navigate\('access'\)\} onOpenMemory=\{\(\)=>navigate\('memory'\)\}\/>/);
 assert.equal((ui.match(/<AdminChatAccess\b/g)||[]).length,1);
 assert.doesNotMatch(ui,/setTab\('requests'\)|setTab\('devices'\)/);
});
test('Admin member directory is presentation-only and preserves every action in one controller',()=>{
 const source=readAdminAccess();
 assert.match(source,/import AdminMemberDirectory from '\.\/AdminMemberDirectory'/);
 assert.match(source,/<AdminMemberDirectory[\s\S]*onToggleMember=\{toggleMember\}[\s\S]*onRemoveMember=\{removeMember\}[\s\S]*onReleaseInstallation=\{releaseInstallation\}[\s\S]*onInspectMemberData=\{inspectMemberData\}/);
 for(const label of ['Músicos autorizados','Actividad registrada','Cambiar de teléfono','Ver datos asociados','Eliminar definitivamente a']){
  assert.ok(directory.includes(label),'Lost roster presentation: '+label);
 }
 assert.doesNotMatch(directory,/new WebSocket|openAdminRealtime\(|adminRemoveMember\(|adminReleaseInstallation\(|adminMemberHistory\(|fetch\(/);
 assert.doesNotMatch(source,/function MemberImpactSummary\(|className="a-member-rows"/);
});

test('authenticated Administrator creates members from a real form, not mock data',()=>{
 assert.match(panel,/Añadir miembro/);
 assert.match(panel,/Añadir y autorizar/);
 assert.match(panel,/adminCreateMember\(session\.token,name\.trim\(\)\)/);
 assert.match(panel,/adminMembers\(token\)/);
 assert.match(panel,/Músicos autorizados/);
 assert.match(panel,/await refreshMembers\(session\.token\)/);
 assert.doesNotMatch(ui,/const fakeMembers|demoRequests|mockSessions/);
});
test('new musician endpoint requires a separate verified Administrator token',()=>{
 assert.match(backend,/url\.pathname === '\/api\/chat\/admin\/members'/);
 assert.match(backend,/if \(!await verifyAdminSession\(request,env\)\)/);
 assert.match(backend,/request\.method === 'POST'/);
 assert.match(backend,/INSERT OR IGNORE INTO chat_members\(username,actor_id,display_name,active\)/);
 assert.match(backend,/created\.meta\?\.changes/);
 assert.match(backend,/Este nombre ya existe en el Administrador/);
 assert.match(backend,/notifyAdminClients\(env,'members'\)/);
 assert.match(api,/adminCreateMember\(token:string,displayName:string\)/);
 assert.match(api,/authenticated\(token,\{method:'POST'/);
});
test('admin cannot leak credential or store privileged session in browser',()=>{
 for(const c of [ui,panel,api,read('../admin.html')]){
  assert.doesNotMatch(c,/localStorage\.|sessionStorage\.|indexedDB\.|V2_ADMIN_LOGIN_SECRET|V2_DEVICE_ADMIN_SECRET/);
 }
 assert.match(panel,/adminLogin\(password\)/);
 assert.match(panel,/adminLogout\(token\)/);
 assert.match(panel,/adminVerify\(session\.token\)/);
 assert.match(api,/cache:'no-store'/);
});
test('Admin recovers a stalled private WebSocket without a duplicate session or socket',()=>{
 const source=readAdminAccess();
 assert.match(source,/watchdog=setTimeout\(/);
 assert.match(source,/opened.readyState===WebSocket.OPEN/);
 assert.match(source,/\},9000\)/);
 assert.match(source,/opened.onopen=\(\)=>\{if\(active&&socket===opened\)clearWatchdog\(\)/);
 assert.match(source,/opened.onclose=e=>\{/);
 assert.match(source,/clearWatchdog\(\);socket=null/);
 assert.match(source,/active=false;clearTimeout\(expiryTimer\);clearWatchdog\(\)/);
 assert.match(source,/adminVerify\(session.token\)/);
 assert.deepEqual(source.match(/(?:window\.)?setInterval\([^;\n]+/g),['window.setInterval(pulse,25000)']);
});
test('real-time admin list invalidates on membership changes',()=>{
 assert.match(api,/new WebSocket\(url,\['havana-v2-admin','admin\.'\+token\]\)/);
 assert.match(panel,/openAdminRealtime\(session\.token/);
 assert.match(panel,/event\.topic==='members'/);
 assert.match(panel,/document\.addEventListener\('visibilitychange',resume\)/);
});
test('musician PWA uses server allowlist instead of device experiments',()=>{
 const pwa=pwaController,android=nativeController;
 assert.match(pwa,/startNamedChatSession\(name\.trim\(\)\)/);
 assert.match(pwaAccess,/Introduce el nombre que el Administrador creó y autorizó/);
 assert.match(android,/startNamedChatSession\(name\.trim\(\)\)/);
 assert.match(backend,/FROM chat_members WHERE username=\? AND active=1/);
 assert.match(backend,/normalizeMusicianName\(payload\?\.displayName\)/);
 assert.match(backend,/replace\(\/\\s\+\/g, ' '\)/);
});
test('original musician offline storage and Chat remain intact',()=>{
 const pwa=pwaController,android=nativeController;
 assert.match(pwa,/loadLocalChat\(\)/);
 assert.match(read('../src/services/local.ts'),/offline-outbox-v1/);
 assert.match(read('../../android/storage/chatStorage.ts'),/havana-v2-chat-local-v1/);
 assert.match(android,/loadNativeLocalChat\(\)/);
 assert.doesNotMatch(pwa,/Enrollment|device_approval_required|checkEnrollment/);
 assert.doesNotMatch(android,/Enrollment|device_approval_required|checkEnrollment/);
});

test('Admin session-management API remains authenticated and excludes the current token; obsolete display stays removed',()=>{
 assert.match(api,/\/api\/chat\/admin\/auth\/sessions/);
 assert.match(api,/\/api\/chat\/admin\/auth\/revoke-others/);
 assert.match(adminAuth,/if\(url\.pathname==='\/api\/chat\/admin\/auth\/revoke-others'&&request\.method==='POST'\)\{[\s\S]*?if\(!await verifyAdminSession\(request,env\)\)return reply\(\{error:'No autorizado'\},401\)/);
 assert.match(adminAuth,/token_hash<>\?[\s\S]*?\.bind\(Date\.now\(\),Date\.now\(\),currentHash\)/);
 assert.doesNotMatch(panel,/Cerrar otras sesiones|refreshOtherSessions|adminRevokeOtherSessions\(/);
 assert.doesNotMatch(api,/adminDeviceRequests\(|adminDeviceAction\(/);
});
test('Administrator frontend defers new versions while its session or unsaved form is active',()=>{
 const main=read('../src/app/admin-main.tsx');
 const admin=read('../src/app/AdminApp.tsx');
 const access=readAdminAccess();
 assert.match(main,/adminSessionActive==='true'/);
 assert.match(main,/formHasDraft/);
 assert.match(main,/adminUpdatePending='true'/);
 assert.match(admin,/havana-admin-update-pending/);
 assert.match(admin,/Se aplicará cuando cierres sesión/);
 assert.match(access,/dataset\.adminSessionActive=session\?'true':'false'/);
});

test('Admin retains an authorized session during network outages and retries on resume',()=>{
 const access=readAdminAccess();
 const api=read('../src/services/admin-api.ts');
 assert.match(api,/export class AdminApiError extends Error/);
 assert.match(api,/export function isAdminUnauthorized/);
 assert.match(api,/reason instanceof AdminApiError && reason\.status===401/);
 assert.match(access,/if\(isAdminUnauthorized\(reason\)\)/);
 assert.match(access,/else setError\('Sin conexión temporal\. La sesión sigue abierta/);
 assert.match(access,/conservamos la sesión y los datos cargados/);
 assert.doesNotMatch(access,/catch\(\(\)=>setSession\(null\)\)/);
});

test('Access to musicians uses only server-confirmed list changes and fresh history',()=>{
 const access=readAdminAccess();
 const deletion=access.indexOf('await adminRemoveMember(session.token,person.actor_id,person.display_name)');
 const confirmedDelete=access.indexOf('setMembers(previous=>previous.filter(item=>item.actor_id!==person.actor_id))');
 assert.ok(deletion>0&&confirmedDelete>deletion,'Do not remove a musician from UI before server confirmation');
 const creation=access.indexOf('const result=await adminCreateMember(session.token,name.trim())');
 const confirmedCreate=access.indexOf('setMembers(previous=>previous.some(item=>item.actor_id===result.member.actor_id)');
 assert.ok(creation>0&&confirmedCreate>creation,'Do not display a created musician before D1 confirmed it');
 assert.match(access,/setHistory\(previous=>\{const next=\{\.\.\.previous\};delete next\[person\.actor_id\];return next;\}\)/);
 assert.match(directory,/historyErrors\[person\.actor_id\]/);
 assert.match(access,/No se pudo consultar el historial en Cloudflare/);
 assert.match(directory,/role="alert">\{error\}/);
});

test('only Administrator-created active names reach the session-minting endpoint',()=>{
 const index=read('../../../cloudflare/src/index.ts');
 const app=pwaController;
 assert.match(app,/startNamedChatSession\(name\.trim\(\)\)/);
 const login=index.indexOf("if (url.pathname === '/api/chat/session' && request.method === 'POST')");
 const lookup=index.indexOf("SELECT username,actor_id,display_name FROM chat_members WHERE username=? AND active=1",login);
 const denial=index.indexOf("if (!member) return respond({ error: 'Tu nombre todavía no está autorizado.",lookup);
 const mint=index.indexOf("const session=await createSession(env,member,request);",denial);
 assert.ok(login>=0 && lookup>login && denial>lookup && mint>denial,
   'Only an active, Administrator-allowlisted name may mint a musician session');
 assert.match(index,/if \(!username\) return respond\(\{ error: 'Escribe tu nombre para entrar' \}, 400, origin\)/);
});

test('Admin heartbeat refreshes only the visible online session and cleans up on exit',()=>{
 assert.match(panel,/if\(!live\|\|running\|\|document\.hidden\|\|!navigator\.onLine\)return/);
 assert.match(panel,/void adminHeartbeat\(token\)/);
 assert.match(panel,/if\(live&&isAdminUnauthorized\(reason\)\)\s*setSession\(current=>current\?\.token===token\?null:current\)/);
 assert.match(panel,/if\(!event\.persisted\)adminCloseOnExit\(token\)/);
 assert.match(panel,/window\.setInterval\(pulse,25000\)/);
 for(const event of ['visibilitychange','online','pagehide']){
  const target=event==='visibilitychange'?'document':'window';
  const handler=event==='pagehide'?'leave':'pulse';
  assert.ok(panel.includes(target+".addEventListener('"+event+"',"+handler+")"));
  assert.ok(panel.includes(target+".removeEventListener('"+event+"',"+handler+")"));
 }
 assert.match(panel,/live=false;window\.clearInterval\(timer\)/);
 assert.match(panel,/if\(event\.type==='admin.ready'\)[^\n]*void refreshMembers\(session\.token\)/);
 assert.match(panel,/adminVerify\(session\.token\)\.then\(\(\)=>\{void refreshMembers\(session\.token\);void refreshDuplicateAlerts\(session\.token\);\}\)/);
 assert.match(adminAuth,/Number\(row\.last_seen_at\)>Date\.now\(\)-LIVE_WINDOW/);
});

test('Administrator reconnects safely after offline and background without duplicate sockets',()=>{
 const panel=readAdminAccess()+'\n'+directory;
 assert.match(panel,/const previous=socket;\s*clearWatchdog\(\);socket=null; \/\/ The next foreground\/online event may connect immediately\./);
 assert.match(panel,/if\(previous&&previous\.readyState!==WebSocket\.CLOSED\)previous\.close\(\)/);
 assert.match(panel,/if\(!active\|\|socket!==opened\)return/);
 assert.match(panel,/socket&&\(socket\.readyState===WebSocket\.OPEN\|\|socket\.readyState===WebSocket\.CONNECTING\)/);
 assert.match(panel,/socket\.readyState===WebSocket\.CLOSING\|\|socket\.readyState===WebSocket\.CLOSED/);
 assert.match(panel,/if\(!document\.hidden&&navigator\.onLine\)/);
 assert.match(panel,/if\(timer!==null\)\{clearTimeout\(timer\);timer=null;\}/);
 assert.match(panel,/document\.addEventListener\('visibilitychange',resume\)/);
 assert.match(panel,/window\.addEventListener\('online',resume\)/);
 assert.match(panel,/window\.addEventListener\('offline',resume\)/);
});

test('Admin history normalizes reduced Chrome device identifiers on the server and hides K in the directory',()=>{
 const historyServer=read('../../../cloudflare/src/modules/admin/member-history.js');
 assert.match(historyServer,/CASE WHEN device_model='K' AND operating_system='Android 10' THEN 'Android \(versión no disponible\)' ELSE operating_system END AS operating_system/);
 assert.match(historyServer,/CASE WHEN device_model='K' THEN NULL ELSE device_model END AS device_model/);
 assert.match(directory,/event\.device_model&&event\.device_model!=='K'/);
});

test('musician removal requires authenticated D1 preview and confirmation',()=>{
 const ui=readAdminAccess();
 const api=read('../src/services/admin-api.ts');
 const server=read('../../../cloudflare/src/modules/admin/member-admin.js');
 const route=read('../../../cloudflare/src/index.ts');
 const preview=ui.indexOf('await adminDeletionPreview(session.token,person.actor_id)');
 const approve=ui.indexOf('const approved=window.confirm(',preview);
 const perform=ui.indexOf('await adminRemoveMember(session.token,person.actor_id,person.display_name)',approve);
 assert.ok(preview>0&&approve>preview&&perform>approve,'Impact must be read and confirmed before deletion');
 assert.match(ui,/!preview.canDelete/);
 assert.match(ui,/Mensajes propios:/);
 assert.match(ui,/Sesiones:/);
 assert.match(api,/adminDeletionPreview\(token:string,actorId:string\)/);
 assert.match(api,/authenticated\(token\)/);
 assert.doesNotMatch(server,/chat_media_assets/);
 assert.match(server,/member-delete-preview/);
 assert.match(route,/api\/chat\/admin\/member-delete-preview/);
});

test('member data inspection can be verified without pressing irreversible trash',()=>{
 const app=readAdminAccess()+'\n'+directory;
 const api=read('../src/services/admin-api.ts');
 const inspect=app.indexOf('async function inspectMemberData(person:AdminMember)');
 const trash=app.indexOf('async function removeMember(person:AdminMember)');
 assert.ok(inspect>0&&trash>inspect,'Read-only inspection must be independent of delete');
 const body=app.slice(inspect,trash);
 assert.match(body,/await adminDeletionPreview\(session\.token,person\.actor_id\)/);
 assert.doesNotMatch(body,/adminRemoveMember\(|window\.confirm\(/,'Inspector must never mutate or confirm a delete');
 assert.match(app,/Ver datos asociados/);
 assert.match(directory,/onClick=\{\(\)=>void onInspectMemberData\(person\)\}/);
 assert.match(directory,/aria-label=\{'Consultar datos asociados a '\+person\.display_name\}/);
 assert.match(app,/function MemberImpactSummary/);
 assert.match(app,/counts\.sessions/);
 assert.match(app,/counts\.historyEvents/);
 assert.match(app,/name=\{person\.display_name\} preview=\{impact\[person\.actor_id\]!\}/);
 assert.match(api,/method:'POST',body:JSON\.stringify\(\{actorId,confirmName\}\)/);
 assert.match(api,/return api<AdminDeletionPreview>/);
 assert.match(api,/authenticated\(token\)/);
});

test('read-only account audit does not carry data into logout',()=>{
 const app=readAdminAccess()+'\n'+directory;
 assert.match(app,/setExpanded\(''\);setHistory\(\{\}\);setHistoryErrors\(\{\}\);setImpact\(\{\}\);setImpactErrors\(\{\}\)/);
 assert.match(app,/delete next\[person\.actor_id\]/);
});

test('Admin deletion covers Chat R2 attachments, Familia albums and safe retry',()=>{
 const panel=readAdminAccess()+'\n'+directory;
 const api=read('../src/services/admin-api.ts');
 const backend=read('../../../cloudflare/src/modules/admin/member-admin.js');
 const route=read('../../../cloudflare/src/index.ts');
 assert.match(panel,/counts\.chatMedia/);
 assert.match(panel,/counts\.familyMedia/);
 assert.match(panel,/counts\.pendingUploads/);
 assert.match(panel,/adminRetryMemberMediaCleanup\(session\.token,cleanupRetry\.actorId\)/);
 assert.match(panel,/Reintentar limpieza R2 de/);
 assert.match(api,/member-media-cleanup/);
 assert.match(api,/cleanupPending:number\|null/);
 assert.match(route,/api\/chat\/admin\/member-media-cleanup/);
 assert.match(backend,/r2_member_delete_queue/);
 assert.match(backend,/DELETE FROM chat_media_objects WHERE sender_id/);
 assert.match(backend,/DELETE FROM family_media WHERE actor_id/);
 assert.match(backend,/cleanupMemberMedia\(env,actorId\)/);
});

test('member counters do not mistake D1 session rows for live connected phones',()=>{
 const panel=readAdminAccess()+'\n'+directory;
 assert.match(panel,/Credenciales de acceso/);
 assert.match(panel,/Las credenciales registradas no equivalen a teléfonos conectados/);
 assert.match(panel,/Las reacciones incluyen las vinculadas al músico o a sus mensajes/);
 assert.match(panel,/<dd>\{counts\.sessions\}<\/dd>/);
});

test('one-musician one-installation alerts never display bearer tokens and release is separate from trash',()=>{
 const panel=readAdminAccess()+'\n'+directory;
 const api=read('../src/services/admin-api.ts');
 const worker=read('../../../cloudflare/src/index.ts');
 assert.match(panel,/Intentos de acceso duplicado/);
 assert.match(panel,/void refreshDuplicateAlerts\(session\.token\)/);
 assert.match(panel,/adminReviewDuplicateLogin\(session\.token,id\)/);
 assert.match(panel,/async function releaseInstallation\(person:AdminMember\)/);
 assert.match(panel,/adminReleaseInstallation\(session\.token,person\.actor_id,person\.display_name\)/);
 assert.match(panel,/Cambiar de teléfono/);
 assert.match(panel,/No se eliminará al músico ni se borrará su información/);
 assert.match(api,/adminDuplicateLogins\(token:string\)/);
 assert.match(api,/authenticated\(token\)/);
 assert.doesNotMatch(worker,/single_device_mode/);
 assert.match(worker,/code:'name_already_bound'/);
 assert.match(worker,/claimFirstInstallation/);
 assert.doesNotMatch(panel,/token_hash|installation_secret|cf-connecting-ip/i);
});

test('legacy device approval endpoints and UIs are permanently removed',()=>{
 const worker=read('../../../cloudflare/src/index.ts');
 const api=read('../../../packages/shared/src/index.ts');
 const access=readAdminAccess();
 for(const code of [worker,api,access]){
  assert.doesNotMatch(code,/device_approval_required|PendingChatDeviceEnrollment|device\/request|device\/status|admin\/device-requests|chat\/pwa\/session/);
 }
 assert.match(worker,/claimFirstInstallation/);
 assert.match(worker,/name_already_bound/);
 assert.match(access,/Intentos de acceso duplicado/);
 assert.match(directory,/Cambiar de teléfono/);
});

test('Administrator Chat uses the existing authenticated session, not a musician login',()=>{
 const frame=read('../src/app/AdminApp.tsx');
 const access=readAdminAccess();
 const viewer=read('../src/features/chat/AdminChatGeneral.tsx');
 const api=read('../src/services/admin-api.ts');
 const worker=read('../../../cloudflare/src/index.ts');
 assert.match(access,/section==='chat'[\s\S]*<AdminChatGeneral/);
 assert.match(frame,/<AdminChatAccess section=\{tab==='home'\?'access':tab\} onOpenAccess=\{\(\)=>navigate\('access'\)\} onOpenMemory=\{\(\)=>navigate\('memory'\)\}\/>/);
 assert.match(access,/<AdminChatGeneral token=\{session\.token\}/);
 assert.match(viewer,/adminChatMessages\(token/);
 assert.match(viewer,/adminDeleteChatMessage\(token,message.seq\)/);
 assert.match(viewer,/admin.chat.message/);
 assert.match(viewer,/m.senderName/);
 assert.doesNotMatch(viewer,/startNamedChatSession|chat.send|textarea|type="submit"/);
 assert.match(api,/\/api\/chat\/admin\/messages/);
 assert.match(worker,/handleAdminChat\(request,env,url,origin,respond\)/);
});

test('Admin login form accepts normal 8+ character passwords and agrees with Worker',()=>{
 const source=read('../../../cloudflare/src/modules/admin/admin-auth.js');
 assert.match(source,/const MIN_SECRET_LENGTH=8;/);
 assert.ok(panel.includes('required minLength={8} maxLength={256}/>'));
 assert.ok(!panel.includes('minLength={40}'));
 assert.ok(panel.includes('adminLogin(password)'));
});

test('O3.1 session lifetime and real-time ownership are separate, with one mounted controller',()=>{
 assert.equal((accessController.match(/useAdminHeartbeat\(session,setSession\)/g)||[]).length,1);
 assert.equal((accessController.match(/useAdminRealtime\(\{session,refreshMembers,refreshDuplicateAlerts,setSession,setError,setRealtime,setChatEvent,onActivity\}\)/g)||[]).length,1);
 assert.doesNotMatch(accessController,/openAdminRealtime\(|adminHeartbeat\(|adminCloseOnExit\(|setInterval\(/);
 assert.equal((realtimeOwner.match(/openAdminRealtime\(session.token,/g)||[]).length,1);
 assert.match(realtimeOwner,/retry=Math.min\(15000,retry\*2\)/);
 assert.match(realtimeOwner,/\},9000\)/);
 assert.match(realtimeOwner,/if\(e.code===4003\)\{setSession\(null\)/);
 assert.doesNotMatch(realtimeOwner,/adminLogin\(|adminLogout\(|adminRemoveMember\(|new WebSocket\(|setInterval\(/);
 assert.equal((heartbeat.match(/window.setInterval\(pulse,25000\)/g)||[]).length,1);
 assert.match(heartbeat,/if\(!live\|\|running\|\|document.hidden\|\|!navigator.onLine\)return/);
 assert.match(heartbeat,/current=>current\?\.token===token\?null:current/);
 assert.match(heartbeat,/if\(!event.persisted\)adminCloseOnExit\(token\)/);
 assert.match(heartbeat,/\[session\?\.token\]/);
 assert.doesNotMatch(heartbeat,/openAdminRealtime|adminLogin\(|adminRemoveMember\(/);
});

test('O3.2 directory, member operations, and session owner are isolated without extra authentication',()=>{
 assert.equal((accessController.match(/useAdminMemberOperations\(\{session,name,busy,setName,setBusy,setSession,setError,setNotice\}\)/g)||[]).length,1);
 assert.doesNotMatch(accessController,/adminMembers\(|adminCreateMember\(|adminRemoveMember\(|adminMemberHistory\(|adminDeletionPreview\(|adminReviewDuplicateLogin\(/);
 assert.doesNotMatch(memberOperations,/adminLogin\(|adminLogout\(|openAdminRealtime\(|new WebSocket\(|useEffect\(|localStorage\.|sessionStorage\./);
 assert.equal((memberOperations.match(/const rosterRequest=useRef\(0\)/g)||[]).length,1);
 assert.match(accessController,/async function logout\(\)[\s\S]*?rosterRequest.current\+\+;[\s\S]*?resetMemberData\(\)/);
 assert.match(memberOperations,/function resetMemberData\(\)\{\s*setMembers\(\[\]\);setLoaded\(false\);/);
 const remove=memberOperations.slice(memberOperations.indexOf('async function removeMember'),memberOperations.indexOf('async function retryMediaCleanup'));
 const preview=remove.indexOf('await adminDeletionPreview'),confirm=remove.indexOf('window.confirm'),perform=remove.indexOf('await adminRemoveMember');
 assert.ok(preview>=0&&confirm>preview&&perform>confirm);
 assert.match(remove,/if\(!preview.canDelete\)/);
 assert.match(remove,/if\(!approved\)return;/);
 assert.match(memberOperations,/if\(!session\|\|releaseBusy\|\|person.installation_bound!==1\)return/);
});

test('activity invalidations refresh only the open history with a bounded delay',()=>{
 assert.match(realtimeOwner,/event\.type==='admin\.invalidate'\|\|event\.type==='admin\.chat\.read'/);
 assert.match(directory,/1500/);
 assert.match(directory,/document\.hidden\|\|!navigator\.onLine/);
 assert.match(directory,/events\.length\|\|0\)>60/);
});


test('admin activity is an open icon timeline and notices use an exclusive focus surface',()=>{
 const notices=read('../src/features/notices/AdminAnnouncements.tsx');
 const css=read('../src/styles/admin/admin-editorial.css');
 assert.match(directory,/ActivityIcon item=\{event\}/);
 assert.match(directory,/a-activity-filters/);
 assert.doesNotMatch(directory,/<small>\{value\.since\}<\/small>/);
 assert.match(notices,/Crear notificación/);
 assert.match(notices,/adminEditAnnouncement\(token,mode\.item\.broadcast_id/);
 assert.match(notices,/adminDeleteAnnouncement\(token,mode\.item\.broadcast_id/);
 assert.match(notices,/showModal\(\)/);
 assert.match(notices,/hn-notice hn-admin-sent-item/);
 assert.match(css,/\.hn-admin-notice-dialog::backdrop/);
});

test('admin navigation keeps Home first and isolates settings without a second session owner',()=>{
 assert.match(ui,/const quickTabs:NavItem\[\]=\[home,\.\.\.tabs\.filter\(item=>\['chat','repertoire','calendar','notices'\]/);
 assert.match(ui,/\{quickTabs\.map\(navButton\)\}/);
 assert.match(ui,/className="hn-admin-settings-shortcut"/);
 assert.doesNotMatch(ui,/hn-admin-home-shortcut/);
 assert.match(accessController,/if\(section==='settings'\)return/);
 assert.match(accessController,/onClick=\{onOpenAccess\}/);
 assert.match(accessController,/onClick=\{onOpenMemory\}/);
 assert.equal((ui.match(/<AdminChatAccess\b/g)||[]).length,1);
});
