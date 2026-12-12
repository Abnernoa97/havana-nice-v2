import {readNativeSource} from './helpers/native-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>path==='apps/android/app/NativeApp.tsx'?
  readNativeSource(import.meta.url):readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Android Calendar has no old 30 second polling and uses the same private CalendarRoom as PWA',()=>{
 const calendar=read('apps/android/features/calendar/NativeCalendar.tsx');
 const transport=read('apps/android/services/native-calendar-live.ts');
 const pwa=read('apps/pwa/src/services/calendar-live.ts');
 const signals=read('apps/android/features/calendar/useNativeCalendarSignals.ts');
 const shell=read('apps/android/features/chat/NativeChatSurface.tsx');
 assert.match(signals,/watchNativeCalendar\(token,reason/);
 assert.match(shell,/useNativeCalendarSignals\(session\?\.token\)/);
 assert.match(calendar,/calendarRevision/);
 assert.doesNotMatch(calendar,/watchNativeCalendar\(/);
 assert.doesNotMatch(calendar,/setInterval|30000|new WebSocket/);
 assert.match(transport,/new WebSocket\(url,\['havana-v2-calendar','session\.'\+token\]\)/);
 assert.match(transport,/calendar\.invalidate/);
 assert.match(transport,/AppState\.addEventListener\('change'/);
 assert.doesNotMatch(transport,/setInterval|30000|localStorage|AsyncStorage|chat_messages|CHAT_ROOMS/);
 assert.match(pwa,/calendar\.invalidate/);
});

test('Músicos reads one authorized roster in both apps without a second login',()=>{
 const shared=read('packages/shared/src/musicians.ts');
 const web=read('apps/pwa/src/features/musicians/MemberMusicians.tsx');
 const native=read('apps/android/features/musicians/NativeMusicians.tsx');
 assert.match(shared,/getFamilyDirectory\(token\)/);
 assert.doesNotMatch(shared,/new WebSocket|fetch\(|adminLogin|\/api\/chat\/admin/);
 assert.match(web,/getMusicianDirectory\(token\)/);
 assert.match(web,/useFamilyLive\(token,false/);
 assert.match(native,/getMusicianDirectory\(token\)/);
 assert.match(native,/openFamilyRealtime\(token,false/);
 assert.match(native,/FAMILY_WS_HANDSHAKE_TIMEOUT_MS/);
 assert.match(read('apps/pwa/src/app/VisualApp.tsx'),/screen==='musicians'&&token\?<MemberMusicians token=\{token\}/);
 assert.match(read('apps/android/app/NativeMemberHome.tsx'),/active==='musicians'\?<NativeMusicians token=\{token\}/);
 assert.match(read('packages/shared/src/memberModules.ts'),/id:'musicians'[^\n]*ready:true,nativeReady:true/);
});
test('one private Repertoire invalidation channel synchronizes Admin, PWA and Android',()=>{
 const entry=read('cloudflare/src/index.ts');
 const room=read('cloudflare/src/modules/calendar/calendar-realtime.js');
 const browserTransport=read('apps/pwa/src/services/calendar-live.ts');
 const nativeTransport=read('apps/android/services/native-calendar-live.ts');
 const admin=read('apps/pwa/src/features/repertoire/AdminRepertoire.tsx');
 const member=read('apps/pwa/src/features/repertoire/MemberRepertoire.tsx');
 const android=read('apps/android/features/repertoire/NativeRepertoire.tsx');
 assert.match(entry,/ctx\.waitUntil\(notifyRepertoireClients\(env\)\)/);
 assert.match(room,/type:'repertoire.invalidate'/);
 assert.match(browserTransport,/watchRepertoire\(token/);
 assert.match(browserTransport,/if\(message\.type==='calendar.invalidate'\)onInvalidate\('changed'\)/);
 assert.match(nativeTransport,/if\(event\.type==='repertoire.invalidate'\)onInvalidate\('repertoire'\)/);
 assert.match(nativeTransport,/if\(event\.type==='calendar.invalidate'\)onInvalidate\('changed'\)/);
 assert.match(admin,/void refreshAll\(\); \/\/ Carga D1 inmediata/);
 assert.match(admin,/watchRepertoire\(token,true/);
 assert.match(member,/void refresh\(\);/);
 assert.doesNotMatch(member,/watchRepertoire\(|watchCalendar\(|new WebSocket/);
 assert.match(member,/\[refresh,calendarRevision\]/);
 assert.match(read('apps/pwa/src/features/calendar/useMemberCalendarSignals.ts'),/watchCalendar\(token,false,reason/);
 assert.match(read('apps/pwa/src/app/VisualApp.tsx'),/<MemberRepertoire token=\{token\} calendarRevision=\{calendarRevision\}/);
 assert.match(browserTransport,/repertoire\.invalidate.*onInvalidate\('repertoire'\)/);
 assert.doesNotMatch(android,/watchNativeRepertoire|watchNativeCalendar|new WebSocket/);
 assert.match(android,/list\.load\(\(\)=>getRepertoireSongs\(token\)\)/);
 assert.match(read('apps/android/features/calendar/useNativeCalendarSignals.ts'),/lists\.invalidate\(\)/);
 for(const s of [admin,member,android])assert.doesNotMatch(s,/setInterval\(/);
});
test('Android HOME has same mobile destinations and visual navigation as PWA, not stale placeholders',()=>{
 const shared=read('packages/shared/src/memberModules.ts');
 const home=read('apps/android/app/NativeMemberHome.tsx');
 const pwa=read('apps/pwa/src/app/VisualApp.tsx');
 assert.match(shared,/id:'repertoire'[^\n]*ready:true,nativeReady:true/);
 assert.match(shared,/id:'family'[^\n]*ready:true,nativeReady:true/);
 assert.match(home,/active==='repertoire'\?<NativeRepertoire token=\{token\}/);
 assert.match(home,/active==='family'\?<NativeFamily token=\{token\}/);
 assert.match(home,/styles\.bottomNav/);
 assert.match(home,/\['home','chat','calendar','repertoire','family','notices'\]/);
 assert.match(home,/width:'100%'/);
 assert.match(pwa,/visual-bottom-nav/);
 assert.doesNotMatch(home,/WebView|startNamedChatSession|restoreNamedChatSession|new WebSocket/);
});

test('Admin Repertorio does not overwrite newer edits with old Calendar/catalog responses',()=>{
 const src=read('apps/pwa/src/features/repertoire/AdminRepertoire.tsx');
 assert.match(src,/const catalogRequest=useRef\(0\)/);
 assert.match(src,/const request=\+\+catalogRequest\.current/);
 assert.match(src,/if\(request!==catalogRequest\.current\)return/);
 assert.match(src,/catalogRequest\.current\+\+;itemsRequest\.current\+\+;stop\(\)/);
 assert.match(src,/e instanceof CalendarHttpError&&e.status===401/);
 assert.match(src,/if\(request===catalogRequest\.current\)setLoading\(false\)/);
});
test('Android and PWA Repertorio share the catalog; assigned event setlists live inside Calendario',()=>{
 const native=read('apps/android/features/repertoire/NativeRepertoire.tsx');
 const pwa=read('apps/pwa/src/features/repertoire/MemberRepertoire.tsx');
 const nativeCalendar=read('apps/android/features/calendar/NativeCalendar.tsx');
 const pwaCalendar=read('apps/pwa/src/features/calendar/CalendarAccordion.tsx');
 const pwaSetlist=read('apps/pwa/src/features/calendar/EventRepertoire.tsx');
 for(const api of ['getRepertoireSongs','safeRepertoireLink','repertoireSection']){
  assert.ok(native.includes(api)&&pwa.includes(api),api);
 }
 assert.match(native,/calendarRevision/);
 assert.doesNotMatch(native,/watchNativeRepertoire|watchNativeCalendar|new WebSocket/);
 assert.match(read('apps/android/services/native-calendar-live.ts'),/AppState\.addEventListener/);
 assert.match(nativeCalendar,/getCalendarEvents/);
 assert.match(pwaCalendar,/getCalendarEvents/);
 assert.match(nativeCalendar,/getEventRepertoire\(token,eventId\)/);
 assert.match(pwaSetlist,/getEventRepertoire\(token,eventId\)/);
 assert.match(nativeCalendar,/<NativeEventRepertoire token=\{token\} eventId=\{item\.id\}/);
 assert.match(pwaCalendar,/<EventRepertoire token=\{token\} eventId=\{item\.id\}/);
 assert.match(nativeCalendar,/item\.completed/);
 assert.match(pwaSetlist,/item\.completed/);
 assert.doesNotMatch(native,/fetch\('https?:|chat_messages|startNamedChatSession|localStorage/);
});

test('Android Familia reads the same albums, authorized grant URLs and real BOOK state as PWA',()=>{
 const native=read('apps/android/features/family/NativeFamily.tsx');
 const pwa=read('apps/pwa/src/features/family/MemberFamily.tsx');
 for(const api of ['getFamilyDirectory','getFamilyAlbumMedia','familyAlbumCount']){
  assert.ok(native.includes(api)&&pwa.includes(api),api);
 }
 assert.match(native,/\/api\/family\/media\//);
 assert.match(native,/getFamilyAlbumMedia\(token,actorId\)/);
 const book=read('apps/android/features/book/NativeBook.tsx');
 const pwaRoute=read('apps/pwa/src/app/PwaReaderRoute.tsx');
 const reader=read('apps/pwa/src/features/book/BookReader.tsx');
 assert.match(native,/<NativeBook token=\{token\} refreshKey=\{bookTick\} embedded familyInline\/>/);
 assert.match(book,/nestedScrollEnabled=\{!familyInline\}/);
 assert.match(book,/bookContextDeliveryScript\(nativeContext\)/);
 assert.doesNotMatch(book,/injectedJavaScriptObject=/);
 assert.match(book,/<WebView<object>/);
 assert.match(book,/source=\{\{uri:READER\}\}/);
 assert.doesNotMatch(book,/Linking\.|Alert\.alert|havana-v2-book-auth|pwaReaderUrl/);
 assert.match(pwaRoute,/const MemberBook=lazy/);
 assert.match(reader,/from 'page-flip'/);
 assert.doesNotMatch(book,/localStorage|AsyncStorage|WebSocket|new PageFlip|\?token=/);
 assert.doesNotMatch(native,/No hay ediciones publicadas todavía/);
 assert.match(native,/<NativeMediaFilm/);
 assert.match(read('apps/android/features/shared/NativeMediaFilm.tsx'),/VideoView/);
 assert.doesNotMatch(native,/MEDIA_BUCKET|CHAT_ROOMS|startNamedChatSession|localStorage|Supabase|HAVANA_CLOUD/);
});

test('Native Chat preserves original bytes and private R2 endpoints with bounded binary uploads',()=>{
 const android=read('apps/android/features/chat/useNativeChatMediaUpload.ts');
 const helper=read('apps/android/services/native-chat-r2-upload.ts');
 const binary=read('apps/android/services/native-chat-binary-upload.ts');
 const batch=read('apps/android/features/chat/native-media-transfer.ts');
 const pwa=read('apps/pwa/src/services/chat-media-upload.ts');
 assert.match(android,/prepareNativeChatFile\(session,ready,\(sent,total\)=>onSent\(sent\/Math.max\(1,total\)\*item.sizeBytes\),ctl.signal\)/);
 assert.match(android,/uploadNativeChatFile\(session,\{/);
 assert.doesNotMatch(android,/Almacenamiento multimedia no configurado/);
 assert.match(android,/mediaUploading/);
 assert.match(helper,/new File\(picked\.uri\)/);
 assert.match(helper,/file.size!==picked.sizeBytes/);
 assert.match(helper,/import \{nativePut\} from '\.\/native-chat-binary-upload'/);
 assert.match(binary,/createUploadTask\(/);
 assert.match(binary,/UploadType\.BINARY_CONTENT/);
 assert.match(binary,/httpMethod:'PUT'/);
 assert.match(binary,/Authorization:'Bearer '\+token/);
 assert.match(binary,/'Content-Length':String\(file.size\)/);
 assert.match(binary,/finally\{task.release\(\);\}/);
 const kotlin=read('apps/android/modules/havana-video-compression/android/src/main/java/expo/modules/havanavideo/HavanaVideoCompressionModule.kt');
 assert.match(helper,/native.uploadRange\(file.uri,url,token,mimeType,start,end-start,key\)/);
 assert.match(helper,/native.cancelUpload\(key\)/);
 assert.match(helper,/native.uploadProgress\(key\)/);
 assert.match(kotlin,/RandomAccessFile\(file, "r"\).use/);
 assert.match(kotlin,/input.seek\(offset\)/);
 assert.match(kotlin,/ByteArray\(64 \* 1024\)/);
 assert.match(kotlin,/override fun contentLength\(\) = length/);
 assert.match(kotlin,/maxRequests = 4; maxRequestsPerHost = 4/);
 assert.match(kotlin,/response.use/);
 assert.match(helper,/5\*1024\*1024/);
 assert.match(helper,/const videoRanges=new NativeVideoRangeScheduler\(\)/);
 assert.match(helper,/videoRanges.run\(\(\)=>runNativeTransferStep/);
 assert.match(helper,/Promise.all\(Array.from\(\{length:Math.min\(4,total\)\},consume\)\)/);
 assert.match(batch,/this.limit=Math.max\(1,Math.floor\(this.limit\/2\)\)/);
 assert.match(batch,/rate<this.baseline\*1.10/);
 assert.doesNotMatch(helper,/index\+=2|numbers.map\(transfer\)/);
 assert.match(helper,/control<Start>\('Recuperar avance del video',base\)/);
 assert.match(helper,/if\(completed.size!==total\)throw Error/);
 assert.doesNotMatch(helper,/temporary\.|readBytes|writeBytes|FileMode|Paths\.cache/);
 assert.match(batch,/items\[i\+1\]&&items\[i\]\?\.kind===items\[i\+1\]\?\.kind\?2:1/);
 assert.match(pwa,/Math\.min\(3,begin\.partCount\)/);
 assert.match(helper,/\/api\/chat\/media\/start/);
 assert.match(helper,/\/complete/);
 assert.match(helper,/\/send/);
 assert.doesNotMatch(helper+binary,/base64|writeAsStringAsync|HAVANA_CLOUD|Drive|Supabase|expoFetch/);
});

test('Android remains an explicit signed batch and the existing install is never reset',()=>{
 const manifest=read('.github/workflows/v2-android-apk.yml');
 const android=read('apps/android/app.json');
 assert.match(manifest,/android-batch\.json/);
 assert.match(manifest,/approved!==true/);
 assert.match(manifest,/apksigner/);
 assert.match(manifest,/apk-signature-gate\.py/);
 assert.match(android,/"package": "com\.havananice\.v2"/);
 assert.doesNotMatch(read('apps/android/app/NativeApp.tsx'),/clearApplicationData|deleteDatabase|uninstallApp/);
});
