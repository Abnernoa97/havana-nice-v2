import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('The administrator uses the musician HOME editorial system, not a separate visual product',()=>{
 const admin=read('apps/pwa/src/app/AdminApp.tsx');
 const entry=read('apps/pwa/src/app/admin-main.tsx');
 const shared=read('apps/pwa/src/styles/home/home.css');
 const ui=read('apps/pwa/src/styles/admin/admin-editorial.css');
 assert.match(admin,/className="a-shell visual-shell hn-admin-editorial hn-admin-minimal"/);
 assert.match(admin,/className="a-header visual-header hn-admin-minimal-header"/);
 assert.match(admin,/className="a-layout visual-layout"/);
 assert.match(admin,/className="a-main visual-content"/);
 assert.match(admin,/className="a-bottom visual-bottom-nav"/);
 assert.match(entry,/import '\.\.\/styles\/home\/home.css'/);
 assert.match(entry,/import '\.\.\/styles\/admin\/admin-editorial.css'/);
 assert.match(shared,/\.visual-bottom-nav/);
 assert.match(ui,/\.hn-admin-minimal \.a-bottom\.visual-bottom-nav\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)\}/);
 assert.doesNotMatch(admin,/Tu espacio de trabajo|visual-welcome|Servidor conectado/);
});

test('Home-first navigation and settings are real; Admin retains the only secure management channel',()=>{
 const admin=read('apps/pwa/src/app/AdminApp.tsx');
 const access=read('apps/pwa/src/features/admin/AdminChatAccess.tsx');
 const server=read('cloudflare/src/modules/admin/admin-auth.js');
 assert.match(admin,/type WorkTab=Exclude<Tab,'home'\|'settings'>/);
 assert.match(admin,/AdminChatAccess section=\{tab==='home'\?'access':tab\} onOpenAccess=\{\(\)=>navigate\('access'\)\} onOpenMemory=\{\(\)=>navigate\('memory'\)\}/);
 assert.match(admin,/id:'memory'/);
 assert.match(admin,/id:'home',name:'Home'/);
 assert.match(admin,/id:'settings',name:'Ajustes'/);
 assert.match(admin,/quickTabs\.map\(navButton\)/);
 assert.match(access,/if\(section==='settings'\)return/);
 assert.match(admin,/id:'access'/);
 assert.match(access,/adminLogin\(password\)/);
 assert.match(access,/restoreAdminDevice\(\)/);
 assert.match(access,/hadVerifiedSession\.current/);
 assert.match(access,/devicePhase==='manual'&&hasLocalDevice/);
 assert.match(access,/explicitLogout\.current=true/);
 assert.doesNotMatch(access,/localStorage\.|sessionStorage\.|document\.cookie/);
 assert.match(access,/if\(!session\)return/);
 assert.match(server,/verifyAdminSession/);
 assert.doesNotMatch(admin,/startNamedChatSession|restoreNamedChatSession|localStorage|sessionStorage|new WebSocket|new D1Database/);
});

test('Admin Chat reuses current private media and deletion controls, without impersonating a musician',()=>{
 const chat=read('apps/pwa/src/features/chat/AdminChatGeneral.tsx');
 const ui=read('apps/pwa/src/styles/admin/admin-editorial.css');
 assert.match(chat,/ChatMediaView/);
 assert.match(chat,/adminChatMessages\(token/);
 assert.match(chat,/adminDeleteChatMessage\(token,message.seq\)/);
 assert.match(chat,/className="a-chat-delete"/);
 assert.match(ui,/\.a-chat-bubble/);
 assert.doesNotMatch(chat,/startNamedChatSession|sendChatMessage|localStorage|new WebSocket/);
});

test('Calendar, songs, and albums reuse musician presentation while retaining admin actions',()=>{
 const calendar=read('apps/pwa/src/features/calendar/AdminCalendar.tsx');
 const repertoire=read('apps/pwa/src/features/repertoire/AdminRepertoire.tsx');
 const family=read('apps/pwa/src/features/family/AdminFamily.tsx');
 const master=read('apps/pwa/src/features/repertoire/MemberRepertoire.tsx');
 assert.match(calendar,/a-cal-event hn-cal-event/);
 assert.match(calendar,/a-cal-summary hn-cal-event-head/);
 assert.match(calendar,/adminDeleteCalendarEvent/);
 assert.match(calendar,/adminCreateCalendarEvent/);
 assert.match(repertoire,/hn-rep-row hn-admin-rep-row/);
 assert.match(repertoire,/adminCreateSong/);
 assert.match(repertoire,/adminDeleteSong/);
 assert.match(repertoire,/adminCompleteEventItem/);
 assert.match(repertoire,/adminReorderEventItems/);
 assert.match(master,/className="hn-rep-row"/);
 assert.match(family,/hn-family-album-art/);
 assert.match(family,/familyPrivateMediaUrl\(item.coverUrl\)/);
 assert.match(family,/FamilyMediaGallery items=\{readyItems\} onDelete=/);
 assert.doesNotMatch(calendar+repertoire+family,/startNamedChatSession|restoreNamedChatSession|new D1Database/);
});

test('Admin uses musician category tabs and wave, with explicit batch authorization only',()=>{
 const src=read('apps/pwa/src/features/repertoire/AdminRepertoire.tsx');
 assert.match(src,/import '\.\/member-repertoire\.css'/);
 assert.match(src,/REPERTOIRE_SECTIONS\.map/);
 assert.match(src,/hn-member-repertoire hn-admin-member-catalog/);
 assert.match(src,/hn-rep-wave-svg/);
 assert.match(src,/adminPublishSongs\(token,ids\.slice\(offset,offset\+250\)\)/);
 assert.match(src,/if\(!window\.confirm\('¿Autorizar /);
 assert.match(src,/const hidden=songs\.filter\(song=>!song\.active\)/);
});

test('General repertoire has no member-specific assignment controls',()=>{
 const src=read('apps/pwa/src/features/repertoire/AdminRepertoire.tsx');
 assert.doesNotMatch(src,/AdminBulkAssignment/);
 assert.match(src,/Repertorio general para todos los integrantes autorizados/);
 assert.match(src,/Mostrar a todos los músicos/);
});

test('Admin edits within the selected song row, with local feedback and a separate add form',()=>{
 const src=read('apps/pwa/src/features/repertoire/AdminRepertoire.tsx');
 const css=read('apps/pwa/src/features/repertoire/admin-repertoire.css');
 assert.match(src,/generalTools&&!editing&&<div className="hn-admin-rep-editor"/);
 const row=src.slice(src.indexOf('categorySongs.map(song=>'),src.indexOf('   <article className="a-rep-section hn-rep-admin-section">',src.indexOf('categorySongs.map(song=>')));
 assert.match(row,/editing\?\.id===song\.id&&<div className="hn-admin-song-inline"/);
 assert.match(row,/\{renderSongFields\(\)\}/);
 assert.match(src,/setSongError\(e instanceof Error\?e\.message/);
 assert.match(src,/adminEditSong\(token,previous\.id,\{\.\.\.form,version:previous\.version\}\)/);
 assert.match(css,/\.hn-admin-song-inline\{grid-column:1\/-1/);
 assert.doesNotMatch(src,/scrollIntoView|window\.scrollTo/);
});
