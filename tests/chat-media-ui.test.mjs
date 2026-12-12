import * as cachePolicy from '../packages/shared/src/cache-policy.ts';
import ts from 'typescript';
import {runInNewContext} from 'node:vm';
import {readPwaSource} from './helpers/pwa-source.mjs';
import {readNativeSource} from './helpers/native-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const read=path=>path==='apps/android/app/NativeApp.tsx'?
  readNativeSource(import.meta.url):path==='apps/pwa/src/app/App.tsx'?readPwaSource(import.meta.url):readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('One shared photo/video format and size policy; runtime Worker controls enablement',()=>{
 const src=read('packages/shared/src/index.ts');
 assert.doesNotMatch(src,/CHAT_MEDIA_UPLOAD_ENABLED/);
 assert.match(src,/export type ChatMediaKind='photo'\|'video'/);
 assert.match(src,/export function validateChatMediaSelection/);
 assert.match(src,/export const CHAT_MEDIA_MAX_PER_SEND=5 as const/);
 assert.match(src,/100\*1024\*1024/);
 assert.match(src,/9_500_000_000/);
 assert.doesNotMatch(src,/audio\/mpeg|mimeTypes:\['audio\//);
});

test('installed Chat local storage keys stay compatible across cleanup releases',()=>{
 const android=read('apps/android/storage/chatStorage.ts');
 const pwa=read('apps/pwa/src/services/local.ts');
 assert.match(android,/const KEY = 'havana-v2-chat-local-v1';/);
 assert.match(pwa,/const DB = 'havana-nice-v2-lab';/);
 assert.match(pwa,/const STORE = 'chat';/);
 assert.match(pwa,/const KEY = 'offline-outbox-v1';/);
 assert.match(android,/session: ChatSession/);
 assert.match(pwa,/session: ChatSession/);
 assert.match(android,/outbox: ChatMessage\[\]/);
 assert.match(pwa,/outbox: ChatMessage\[\]/);
});

test('Android native and iPhone PWA share the same Chat decisions, not alternate backends',()=>{
 const android=read('apps/android/app/NativeApp.tsx')+'\n'+read('apps/android/features/chat/NativeChatTimeline.tsx')+'\n'+read('apps/android/features/chat/useNativeMediaSelection.ts');
 // ChatTimeline is presentation-only, but owns the shared delivery-label rendering.
 const pwa=read('apps/pwa/src/app/App.tsx')+'\n'+read('apps/pwa/src/features/chat/ChatTimeline.tsx')+'\n'+read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const sharedEvents=read('packages/shared/src/chat-events.ts');
 const common=[
  'restoreNamedChatSession','getChatSnapshot','reconcileChatSnapshot',
  'reconcileUpdatedMessage','reconcileDeletedMessage','reconcileReactions',
  'groupChatMediaMessages','newClientMessageId','validateChatMediaSelection',
  'CHAT_MEDIA_MAX_PER_SEND','getChatMediaAvailability(session)'
 ];
 for(const [label,src] of [['Android',android+sharedEvents],['PWA',pwa+sharedEvents]]){
  for(const symbol of common)assert.ok(src.includes(symbol),label+' missing canonical '+symbol);
  assert.match(src,/function sendSelectedMedia\(\)\{|async function sendSelectedMedia\(\)\{/);
  if(label==='PWA')assert.match(src,/uploadChatFile\(session,item\.file,item\.selection\.kind/);
  assert.doesNotMatch(src,/HAVANA_CLOUD|cloud-media-adapter|media-upload\./);
 }
});

test('Android and PWA share one authenticated media-availability fetch without obsolete upload state',()=>{
 const shared=read('packages/shared/src/index.ts');
 assert.match(shared,/export async function getChatMediaAvailability/);
 assert.match(shared,/cache:'no-store'/);
 for(const path of ['apps/android/app/NativeApp.tsx','apps/pwa/src/app/App.tsx']){
  const source=read(path);
  assert.match(source,/getChatMediaAvailability\(session\)/);
  if(path.includes('/android/'))assert.match(source,/uploadNativeChatFile/);
  assert.doesNotMatch(source,/mediaBatchId|batchIndex/);
  assert.doesNotMatch(source,/fetch\(HAVANA_V2_DEV_API_BASE_URL\+'\/api\/chat\/media\/status'/);
 }
});

test('PWA attachment menu only offers Fotos and Video, with distinct media filters',()=>{
 const src=read('apps/pwa/src/app/App.tsx');
 const css=read('apps/pwa/src/styles/chat/chat.css');
 const picker=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const icon=read('apps/pwa/src/features/chat/ChatComposerIcon.tsx');
 const start=src.indexOf("composerPanel==='attachments'&&<div");
 const end=src.indexOf("composerPanel==='emojis'&&<div",start);
 assert.ok(start>=0&&end>start);
 const menu=src.slice(start,end);
 assert.match(menu,/>Fotos<\/span>/);
 assert.match(menu,/>Video<\/span>/);
 assert.match(menu,/openGalleryMedia\('photo'\)/);
 assert.match(menu,/openGalleryMedia\('video'\)/);
 assert.equal((menu.match(/<button type="button"/g)||[]).length,2);
 assert.doesNotMatch(menu,/Galería|Cámara|Fotos y videos|Foto o video|openCamera/);
 assert.match(icon,/case 'video':shape=/);
 assert.equal((src.match(/<input className="chat-media-hidden-input" type="file"/g)||[]).length,3);
 assert.match(src,/ref=\{photosPicker\}/);
 assert.match(src,/ref=\{videoPicker\}/);
 assert.match(src,/accept="image\/\*"/);
 assert.match(src,/accept="video\/\*"/);
 for(const old of ['galleryPicker','openMediaPicker','chat-attach-button','chat-media-menu',
  'mediaMenuOpen','mediaInputs','chat-attachments-popover button small']){
  assert.ok(!src.includes(old)&&!css.includes(old),'Obsolete source: '+old);
 }
 assert.match(src,/sendSelectedMedia/);
 assert.match(src,/multiple onChange=/);
 assert.match(picker,/mediaQueue\.current\.length\+files\.length>CHAT_MEDIA_MAX_PER_SEND/);
 assert.match(src,/<PwaChatMediaQueuePreview/);
 const preview=read('apps/pwa/src/features/chat/PwaChatMediaQueuePreview.tsx');
 assert.match(preview,/selectedMedia\.map\(item=>/);
 assert.match(preview,/onRemove\(item.id\)/);
 assert.doesNotMatch(preview,/startNamedChatSession|new WebSocket|uploadChatFile|localStorage|MEDIA_BUCKET/);
 assert.equal(existsSync(new URL('../apps/pwa/src/media-upload.ts',import.meta.url)),false);
});

test('PWA camera icon requests camera capture directly instead of media gallery',()=>{
 const src=read('apps/pwa/src/app/App.tsx');
 const picker=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 assert.match(picker,/const openCamera=\(\)=>/);
 assert.match(picker,/const picker=cameraPicker\.current;[\s\S]*?picker\.click\(\)/);
 assert.match(src,/onClick=\{openCamera\}/);
 assert.match(src,/ref=\{cameraPicker\}/);
 assert.match(src,/accept="image\/\*" capture="environment"/);
 assert.match(src,/chooseMedia\('camera','photo'/);
 assert.doesNotMatch(src,/accept="image\/\*,video\/\*"\s*capture/);
 assert.match(picker,/URL.createObjectURL\(file\)/);
 assert.match(picker,/URL.revokeObjectURL\(removed.selection.uri\)/);
 assert.match(src,/onSubmit=\{event=>\{event.preventDefault\(\);if\(selectedMedia/);
});

test('Android native: two gallery filters, camera direct, no legacy extra menu',()=>{
 const src=read('apps/android/app/NativeApp.tsx');
 const icons=read('apps/android/features/chat/ChatComposerIcon.tsx');
 const picker=read('apps/android/features/chat/useNativeMediaSelection.ts');
 const manifest=JSON.parse(read('apps/android/package.json'));
 const lock=JSON.parse(read('package-lock.json'));
 const config=JSON.parse(read('apps/android/app.json'));
 assert.equal(manifest.dependencies['expo-image-picker'],'~58.0.10');
 assert.equal(lock.packages['apps/android'].dependencies['expo-image-picker'],'~58.0.10');
 assert.equal(lock.packages['node_modules/expo-image-picker'].version,'58.0.10');
 assert.ok(config.expo.plugins.some(x=>Array.isArray(x)&&x[0]==='expo-image-picker'));
 assert.match(src,/chooseNativeMedia\('gallery','photo'\)/);
 assert.match(src,/chooseNativeMedia\('gallery','video'\)/);
 assert.match(src,/chooseNativeMedia\('camera'\)/);
 assert.match(src,/useNativeMediaSelection\(/);
 assert.match(picker,/mediaTypes:source==='camera'\?\['images','videos'\]:kind==='photo'\?\['images'\]:\['videos'\]/);
 assert.match(picker,/launchImageLibraryAsync\(options\)/);
 assert.match(picker,/launchCameraAsync\(options\)/);
 assert.match(picker,/requestCameraPermissionsAsync\(\)/);
 assert.match(icons,/name==='video'/);
 const start=src.indexOf("composerPanel==='attachments'&&<View");
 const end=src.indexOf("composerPanel==='emojis'&&<View",start);
 assert.ok(start>=0&&end>start);
 const menu=src.slice(start,end);
 assert.match(menu,/>Fotos<\/Text>/);
 assert.match(menu,/>Video<\/Text>/);
 assert.equal((menu.match(/<Pressable style=\{styles.attachmentItem\}/g)||[]).length,2);
 assert.doesNotMatch(menu,/Galería|Cámara|Fotos y videos|Foto o video/);
 for(const old of ['cameraSymbol','attachmentDescription','mediaMenuOpen','styles.mediaMenu',
  'styles.mediaPlus','styles.sendButton'])
  assert.ok(!src.includes(old),'Obsolete Android UI: '+old);
 assert.match(src,/sendSelectedMedia/);
 assert.match(picker,/quality:1/);
 assert.match(picker,/allowsMultipleSelection:source==='gallery'/);
 assert.match(picker,/selectionLimit:source==='gallery'\?free:1/);
 assert.match(src,/<NativeChatMediaQueuePreview/);
 const preview=read('apps/android/features/chat/NativeChatMediaQueuePreview.tsx');
 assert.match(preview,/selectedMedia\.map\(item=>/);
 assert.match(preview,/onRemove\(item\)/);
 assert.doesNotMatch(preview,/startNamedChatSession|new WebSocket|uploadNativeChatFile|AsyncStorage|MEDIA_BUCKET/);
 assert.equal(manifest.dependencies['expo-file-system'],'~58.0.11');
 assert.equal(existsSync(new URL('../apps/android/media-upload.ts',import.meta.url)),false);
});

test('Emoji and real voice microphone share one Chat composer on iPhone and Android',()=>{
 const pwa=read('apps/pwa/src/features/chat/PwaChatSurface.tsx');
 const native=read('apps/android/features/chat/NativeChatSurface.tsx');
 const pwaVoice=read('apps/pwa/src/features/chat/PwaChatVoiceRecorder.tsx');
 const nativeVoice=read('apps/android/features/chat/NativeChatVoiceRecorder.tsx');
 assert.match(pwa,/aria-label="Insertar emoji"/);
 assert.match(native,/accessibilityLabel="Insertar emoji"/);
 assert.match(pwa,/<PwaChatVoiceRecorder disabled/);
 assert.match(native,/<NativeChatVoiceRecorder disabled/);
 assert.match(pwaVoice,/getUserMedia/);
 assert.match(pwaVoice,/MediaRecorder/);
 assert.match(nativeVoice,/useAudioRecorder/);
 assert.match(nativeVoice,/requestRecordingPermissionsAsync/);
 assert.doesNotMatch(pwa,/Los mensajes de voz se habilitarán/);
 assert.doesNotMatch(native,/Los audios estarán disponibles/);
});

test('V2 does not contain an external storage service binding',()=>{
 const config=JSON.parse(read('cloudflare/wrangler.jsonc'));
 assert.equal(config.name,'havana-nice-v2-dev');
 assert.deepEqual(config.services||[],[]);
 assert.deepEqual(config.vars,{HAVANA_ENV:'development',V2_ADMIN_LOGIN_MODE:'enabled'});
});

test('Media-only bubbles remain visual across Chat PWA, native and Administrator',()=>{
 const pwa=read('apps/pwa/src/app/App.tsx');
 const timeline=read('apps/pwa/src/features/chat/ChatTimeline.tsx');
 const android=read('apps/android/features/chat/NativeChatTimeline.tsx');
 const admin=read('apps/pwa/src/features/chat/AdminChatGeneral.tsx');
 assert.match(timeline,/!message\.media&&<div>\{message\.text\}<\/div>/);
 assert.match(android,/!message\.media\?<Text/);
 assert.match(admin,/!m\.media&&<p>\{m\.text\}<\/p>/);
 assert.match(timeline,/message\.media&&<ChatMediaView/);
 assert.match(admin,/m\.media&&<ChatMediaView/);
 assert.match(android,/message\.media\?<NativeChatMediaView/);
});
test('PWA Chat Timeline stays presentation-only: one session, one history engine, no extra socket',()=>{
 const controller=read('apps/pwa/src/app/App.tsx');
 const timeline=read('apps/pwa/src/features/chat/ChatTimeline.tsx');
 assert.match(controller,/<ChatTimeline messages=\{messages\}/);
 assert.match(controller,/onLoadOlder=\{onTimelineLoadOlder\}/);
 assert.match(controller,/onMessageLongPress=\{onTimelineLongPress\}/);
 assert.match(timeline,/onSwipeRight=\{\(\)=>onReply\(message\)\}/);
 assert.match(timeline,/onLongPress=\{anchor=>onMessageLongPress\(message,anchor\)\}/);
 assert.match(timeline,/display\.deliveryFor\(message\)/);
 assert.match(timeline,/buildChatDisplayIndex\(messages,reactions,receipts,actorId\)/);
 assert.doesNotMatch(timeline,/new WebSocket|startNamedChatSession|restoreNamedChatSession|saveLocalChat|uploadChatFile/);
});
test('Native Chat timeline is presentation-only; original scroll ownership stays in Expo App',()=>{
 const controller=read('apps/android/app/NativeApp.tsx');
 const timeline=read('apps/android/features/chat/NativeChatTimeline.tsx');
 assert.match(controller,/import NativeChatTimeline from '\.\/NativeChatTimeline'/);
 assert.match(controller,/<NativeChatTimeline[\s\S]*onContentSizeChange=\{onTimelineContentChange\}/);
 assert.match(controller,/onScrollBeginDrag=\{onTimelineScrollBeginDrag\}/);
 assert.match(controller,/onScrollEndDrag=\{onTimelineScrollEndDrag\}/);
 assert.match(timeline,/<FlatList/);
 assert.match(timeline,/data=\{visibleMessages\}/);
 assert.match(timeline,/keyExtractor=\{message=>message.senderId\+':'\+message.clientMessageId\}/);
 assert.match(timeline,/removeClippedSubviews=\{false\}/);
 assert.match(timeline,/onScrollBeginDrag=\{onScrollBeginDrag\}/);
 assert.match(timeline,/onScrollEndDrag=\{onScrollEndDrag\}/);
 assert.match(timeline,/onMomentumScrollEnd=\{onScrollEndDrag\}/);
 assert.match(timeline,/onLongPress=\{\(anchor\) => onMessageLongPress\(message,anchor\)\}/);
 assert.match(timeline,/onReply=\{\(\) => onReply\(message\)\}/);
  assert.match(timeline,/<NativeChatMediaView media=\{message\.media\} session=\{session\} compact=\{compact\}/);
 assert.doesNotMatch(timeline,/new WebSocket|openChatSocket\(|startNamedChatSession\(|saveNativeLocalChat\(|uploadNativeChatFile\(/);
 assert.doesNotMatch(controller,/<SwipeableBubble|<NativeChatMediaView/);
});
test('Native photos and videos run in separate modules with preserved quality',()=>{
  const media=read('apps/android/features/chat/NativeChatMediaView.tsx');
  const photo=read('apps/android/features/chat/NativeChatPhoto.tsx');
  const video=read('apps/android/features/chat/NativeChatVideo.tsx');
  const film=read('apps/android/features/shared/NativeMediaFilm.tsx');
  const grant=read('apps/android/features/chat/native-chat-media-grant.ts');
  const cache=read('apps/android/storage/chatPhotoCache.ts');
  const packageManifest=JSON.parse(read('apps/android/package.json'));
  assert.equal(packageManifest.dependencies['expo-video'],'58.0.13');
  assert.match(media,/<NativeChatPhoto media=\{media\}/);
  assert.match(media,/<NativeChatVideo media=\{media\}/);
  assert.match(photo,/cached\.exists&&cached\.size===media\.sizeBytes/);
  assert.match(photo,/setPhoto\(uri\)/);
  assert.match(photo,/<Modal visible=\{!onOpen&&enlarged&&!!photo\}/);
  assert.match(photo,/cacheWholePhoto\(media,signed,session\.actorId\)/);
  assert.match(film,/useVideoPlayer/);
  assert.match(film,/<VideoView player=\{player\} nativeControls/);
  assert.match(film,/surfaceType="surfaceView"/);
  assert.doesNotMatch(film,/surfaceType="textureView"/);
  assert.match(video,/<NativeMediaFilm key=\{signed\} url=\{signed\}/);
  assert.doesNotMatch(video,/useVideoPlayer/);
   assert.match(film,/player\.addListener\('statusChange'/);
   assert.match(video,/onPress=\{\(\)=>setAttempt/);
  assert.match(grant,/Authorization:'Bearer '\+token/);
  assert.match(cache,/File\.downloadFileAsync/);
  assert.match(cache,/finished\.size!==media\.sizeBytes/);
  assert.doesNotMatch(media,/useVideoPlayer|cacheWholePhoto|Image\.getSize/);
});

test('Native photo cache housekeeping touches only abandoned V2 transfers',()=>{
  const photo=read('apps/android/features/chat/NativeChatPhoto.tsx');
  const cache=read('apps/android/storage/chatPhotoCache.ts');
  assert.match(cache,/PARTIAL_TRANSFER_TTL=NATIVE_CACHE_POLICY\.chatPhoto\.partialTtl/);
  assert.equal(cachePolicy.NATIVE_CACHE_POLICY.chatPhoto.partialTtl,24*60*60*1000);
  assert.match(cache,/function pruneAbandonedPhotoTransfers\(\)/);
  assert.match(cache,/Paths\.cache\.list\(\)/);
  assert.match(cache,/entry instanceof File/);
  assert.match(cache,/entry\.modificationTime/);
  assert.match(cache,/hn-v2-photo-transfer-/);
  assert.match(cache,/\.part\$/);
  assert.match(cache,/if\(now-lastPartialTransferSweep<PARTIAL_TRANSFER_TTL\)return/);
  assert.match(cache,/cached\.exists&&cached\.size===media\.sizeBytes/);
  assert.match(photo,/from '\.\.\/\.\.\/storage\/chatPhotoCache'/);
  assert.doesNotMatch(cache,/Paths\.cache\.delete\(\)|hn-v2-chat-photo-.*\.delete\(/);
});

test('Web and Admin share one gallery with cached previews and deferred originals',()=>{
 const web=read('apps/pwa/src/features/chat/ChatMediaView.tsx');
 const thumb=read('apps/pwa/src/features/chat/chat-photo-preview.ts');
 const viewer=read('apps/pwa/src/features/chat/ChatMediaGallery.tsx');
 const admin=read('apps/pwa/src/features/chat/AdminChatGeneral.tsx');
 const css=read('apps/pwa/src/styles/chat/chat.css');
 assert.match(web,/useChatMediaPreview\(media,token\)/);
 assert.match(web,/className="hn-chat-photo"/);
 assert.match(web,/onClick=\{\(\)=>onOpen\(media\.assetId\)\}/);
 assert.match(admin,/<ChatMediaGallery items=\{gallery\.items\}/);
 assert.match(viewer,/const showing=loaded\?url:cover/);
 assert.match(viewer,/URL\.createObjectURL\(blob\)/);
 assert.match(thumb,/CHAT_PREVIEW_LONG_EDGE=1440/);
 assert.match(thumb,/CHAT_PREVIEW_JPEG_QUALITY=\.92/);
 assert.match(thumb,/canvas\.toBlob/);
 assert.match(thumb,/originalType==='image\/png'\?'image\/png':'image\/jpeg'/);
 assert.doesNotMatch(css,/\.hn-chat-photo\{[^}]*max-height:/);
 assert.doesNotMatch(css,/\.hn-chat-video-cover\{[^}]*aspect-ratio:4\/5/);
});

test('one real R2 uploader for optimized PWA photos and video originals',()=>{
 const uploader=read('apps/pwa/src/services/chat-media-upload.ts');
 const member=read('apps/pwa/src/app/App.tsx');
 const preview=read('apps/pwa/src/features/chat/PwaChatMediaQueuePreview.tsx');
 const backend=read('cloudflare/src/modules/chat/chat-media.js');
 assert.match(uploader,/!begin\.multipart/);
 assert.match(uploader,/5\*1024\*1024/);
 assert.match(uploader,/Math\.min\(3,begin\.partCount\)/);
 assert.match(uploader,/WeakMap<File,string>/);
 assert.match(uploader,/xhr\.upload\.onprogress/);
 assert.match(uploader,/\/complete/);
 assert.match(uploader,/\/send/);
 assert.match(member,/mediaProgress/);
 assert.match(member,/<PwaChatMediaQueuePreview/);
 assert.match(preview,/progress aria-label="Progreso de subida"/);
 assert.match(backend,/message_seq/);
 assert.doesNotMatch(uploader,/HAVANA_CLOUD|Supabase|Drive/);
});

test('Member PWA visual messages are frameless, preserve gestures and fill odd mosaics',()=>{
 const timeline=read('apps/pwa/src/features/chat/ChatTimeline.tsx');
 const css=read('apps/pwa/src/styles/chat/chat.css');
 assert.match(timeline,/const visual=message\.media\?\.kind==='photo'\|\|message\.media\?\.kind==='video'/);
 assert.match(timeline,/tiled\?' hn-chat-gallery-tile':visual\?' hn-chat-visual':''/);
 assert.match(timeline,/!owned&&!tiled&&<span className="sender">/);
 assert.match(timeline,/onSwipeRight=\{\(\)=>onReply\(message\)\}/);
 assert.match(timeline,/onLongPress=\{anchor=>onMessageLongPress\(message,anchor\)\}/);
 assert.match(css,/\.chat-messages \.bubble\.hn-chat-visual\{[^}]*padding:0;[^}]*background:transparent/);
 assert.match(css,/\.chat-messages \.hn-chat-visual>\.hn-chat-media\{width:100%;margin:0\}/);
 assert.match(css,/\.hn-chat-image-button \.hn-chat-photo\{position:static;inset:auto;width:100%;height:auto;object-fit:contain\}/);
 assert.match(css,/\.hn-chat-media-mosaic>\.hn-chat-gallery-tile:first-child:nth-last-child\(odd\)\{grid-column:1\/-1;aspect-ratio:2\/1\}/);
 assert.match(css,/\.chat-messages :is\(\.hn-chat-visual,\.hn-chat-media-cluster\) \.hn-chat-video-caption\{display:none\}/);
 assert.match(timeline,/!tiled&&owned&&delivery\(message\)/);
 assert.match(timeline,/mine&&delivery\(group\[group\.length-1\]!,true\)/);
});

test('Android visual messages are frameless and smaller without changing original media or reconnect transport',()=>{
 const timeline=read('apps/android/features/chat/NativeChatTimeline.tsx');
 const styles=read('apps/android/styles/chat-styles.ts');
 const media=read('apps/android/features/chat/NativeChatMediaView.tsx');
 const photo=read('apps/android/features/chat/NativeChatPhoto.tsx');
 const surface=read('apps/android/features/chat/NativeChatSurface.tsx');
 assert.match(timeline,/const visual=message\.media\?\.kind==='photo'\|\|message\.media\?\.kind==='video'/);
 assert.match(timeline,/visual\?\[styles\.visualBubble,mine\?styles\.galleryMine:styles\.galleryTheirs\]/);
 assert.match(styles,/visualBubble:\{[^}]*padding:0,[^}]*backgroundColor:'transparent'/);
 assert.match(styles,/galleryCluster:\{width:'64%',maxWidth:250/);
 assert.match(media,/Math\.min\(250,Math\.floor\(\(screenWidth-36\)\*\.64\)\)/);
 assert.match(photo,/Math\.round\(screenHeight\*\.42\)/);
 assert.match(photo,/resizeMode=\{compact\?'cover':'contain'\}/);
 assert.match(photo,/cacheWholePhoto\(media,signed,session\.actorId\)/);
 assert.match(surface,/const chatOffline=!!session&&activeScreen==='chat'&&connection!=='en vivo'/);
 assert.match(surface,/setTimeout\(\(\)=>setShowConnectionHint\(true\),15000\)/);
 assert.match(surface,/return\(\)=>clearTimeout\(timer\)/);
 assert.match(surface,/chatOffline&&showConnectionHint\?<Pressable/);
 assert.match(surface,/retryAttempts\.current = 0; connect\(session\)/);
});

test('Native verified originals may persist without changing transport, quality or drafts',()=>{
 const cache=read('apps/android/storage/chatPhotoCache.ts');
 const gallery=read('apps/android/features/chat/NativeChatGallery.tsx');
 const upload=read('apps/android/features/chat/useNativeChatMediaUpload.ts');
 assert.match(cache,/PERSISTENT_BUDGET=NATIVE_CACHE_POLICY\.chatPhoto\.budget/);
 assert.equal(cachePolicy.NATIVE_CACHE_POLICY.chatPhoto.budget,512*1024*1024);
 assert.match(cache,/FREE_RESERVE=NATIVE_CACHE_FREE_RESERVE/);
 assert.equal(cachePolicy.NATIVE_CACHE_FREE_RESERVE,256*1024*1024);
 assert.match(cache,/Paths\.availableDiskSpace<bytes\+FREE_RESERVE/);
 assert.match(cache,/retainedBytes\+bytes>PERSISTENT_BUDGET/);
 assert.match(cache,/new File\(Paths\.document,PERSISTENT_PREFIX\+owner/);
 assert.match(cache,/kept\?\.exists&&kept\.size===media\.sizeBytes/);
 assert.match(cache,/return legacyPhotoPath\(media\)/);
 assert.match(cache,/return await commitVerifiedPhoto\(media,finished,actorId\)/);
 assert.match(cache,/return await commitVerifiedPhoto\(media,temporary,actorId\)/);
 assert.match(gallery,/photoPath\(media,session\.actorId\)/);
 assert.match(upload,/seedConfirmedNativePhoto\(media,item\.uri,session\.actorId\)/);
 assert.doesNotMatch(cache,/Paths\.document\.delete|Paths\.cache\.delete|new WebSocket/);
});

function mockNativePhotoStorage({freeBytes=1024*1024*1024,failRetainedMove=false,downloadBytes=4096}={}){
 const files=new Map();let downloads=0,copies=0;
 class MockFile {
  constructor(base,name){this.uri=name===undefined?base:(base.uri+'/'+name);}
  get name(){return this.uri.split('/').at(-1);}
  get exists(){return files.has(this.uri);}
  get size(){return files.get(this.uri)??0;}
  get modificationTime(){return Date.now();}
  delete(){files.delete(this.uri);}
  move(target){
   if(failRetainedMove&&target.uri.startsWith('file:///document/'))throw Error('Private disk unavailable');
   if(!this.exists)throw Error('Missing source');
   files.set(target.uri,this.size);files.delete(this.uri);this.uri=target.uri;
  }
  copy(target){if(!this.exists)throw Error('Missing source');copies++;files.set(target.uri,this.size);}
  static async downloadFileAsync(_url,target){downloads++;files.set(target.uri,downloadBytes);return target;}
 }
 const directory=uri=>({uri,list:()=>[...files.keys()].filter(key=>key.startsWith(uri+'/')).map(key=>new MockFile(key))});
 const Paths={cache:directory('file:///cache'),document:directory('file:///document'),availableDiskSpace:freeBytes};
 const exports={};
 runInNewContext(ts.transpileModule(read('apps/android/storage/chatPhotoCache.ts'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
 }).outputText,{exports,require:name=>{if(name==='expo-file-system')return {File:MockFile,Paths};if(name==='@havana/shared')return cachePolicy;throw Error(name);},Date,Map,Number,Math,Error,Promise,Array});
 return {api:exports,files,get downloads(){return downloads;},get copies(){return copies;}};
}
const retainedMedia={assetId:'0123456789abcdef0123456789abcdef',kind:'photo',mimeType:'image/jpeg',name:'photo.jpg',sizeBytes:4096};
test('Android retained photo is verified once and immediately reused within its musician scope',async()=>{
 const mock=mockNativePhotoStorage(),{api}=mock;
 const [first,second]=await Promise.all([
  api.cacheWholePhoto(retainedMedia,'https://test.invalid/photo','member:one'),
  api.cacheWholePhoto(retainedMedia,'https://test.invalid/photo','member:one')
 ]);
 assert.equal(first,second);
 assert.ok(first.startsWith('file:///document/'));
 assert.equal(mock.downloads,1);
 assert.equal(api.photoPath(retainedMedia,'member:one').uri,first);
 assert.equal(await api.cacheWholePhoto(retainedMedia,'https://test.invalid/photo','member:one'),first);
 assert.equal(mock.downloads,1);
 assert.notEqual(api.photoPath(retainedMedia,'member:two').uri,first);
 const other=await api.cacheWholePhoto(retainedMedia,'https://test.invalid/photo','member:two');
 assert.notEqual(first,other);assert.equal(mock.downloads,2);
});
test('Android storage pressure and failed persistent moves preserve the old verified cache path',async()=>{
 for(const opts of [{freeBytes:100*1024*1024},{failRetainedMove:true}]){
  const mock=mockNativePhotoStorage(opts),{api}=mock;
  const uri=await api.cacheWholePhoto(retainedMedia,'https://test.invalid/photo','member:one');
  assert.ok(uri.startsWith('file:///cache/'));
  assert.equal(api.photoPath(retainedMedia,'member:one').size,4096);
  assert.equal(mock.downloads,1);
 }
});
test('Android confirmed sender photo is copied only once and never removes the selected original',async()=>{
 const mock=mockNativePhotoStorage(),{api,files}=mock;
 const selected='file:///gallery/photo.jpg';files.set(selected,4096);
 await api.seedConfirmedNativePhoto(retainedMedia,selected,'member:one');
 assert.equal(mock.copies,1);assert.equal(mock.downloads,0);
 assert.equal(files.get(selected),4096);
 assert.ok(api.photoPath(retainedMedia,'member:one').uri.startsWith('file:///document/'));
 assert.equal(await api.cacheWholePhoto(retainedMedia,'https://test.invalid/photo','member:one'),api.photoPath(retainedMedia,'member:one').uri);
 assert.equal(mock.downloads,0);
});
test('Android never admits a partial photo into either completed cache',async()=>{
 const mock=mockNativePhotoStorage({downloadBytes:4095});
 await assert.rejects(mock.api.cacheWholePhoto(retainedMedia,'https://test.invalid/photo','member:one'),/No se recibió/);
 assert.equal(mock.files.size,0);
});

test('Only Chat video playback opts into native range caching, with direct fallback and short session-scoped grants',()=>{
 const film=read('apps/android/features/shared/NativeMediaFilm.tsx');
 const grant=read('apps/android/features/chat/native-chat-media-grant.ts');
 const gallery=read('apps/android/features/chat/NativeChatGallery.tsx');
 assert.match(film,/cacheVideo=false/);
 assert.match(film,/useVideoPlayer\(\{uri:url,useCaching:cacheVideo\}/);
 assert.match(film,/player\.replaceAsync\(\{uri:url,useCaching:false\}\)/);
 assert.match(gallery,/<NativeMediaFilm key=\{url\} url=\{url\} cacheVideo/);
 assert.match(grant,/VIDEO_GRANT_MS=2\*60\*1000,VIDEO_GRANT_LIMIT=24/);
 assert.match(grant,/videoOwner!==token\)\{videoOwner=token;videoGrants\.clear\(\)/);
 assert.match(grant,/signal\.aborted\|\|videoOwner!==token/);
 assert.doesNotMatch(grant,/localStorage|Storage\.setItem|File\.downloadFileAsync/);
 assert.doesNotMatch(read('apps/android/features/family/NativeFamily.tsx'),/cacheVideo/);
});
test('Native video playback grants do not outlive their member or short reuse period',async()=>{
 const source=read('apps/android/features/chat/native-chat-media-grant.ts').replace("import {HAVANA_V2_DEV_API_BASE_URL as API} from '@havana/shared';","const API='https://worker.example';");
 let now=1000,calls=0;
 const exports={};
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Map,Error,Date:{now:()=>now},encodeURIComponent,fetch:async()=>({ok:true,json:async()=>({url:'https://worker.example/api/chat/media/a/file?token='+(++calls)})})});
 const signal=new AbortController().signal;
 const a=await exports.requestNativeChatVideoUrl('a','one',signal);
 assert.equal(await exports.requestNativeChatVideoUrl('a','one',signal),a);assert.equal(calls,1);
 now+=120001;
 const b=await exports.requestNativeChatVideoUrl('a','one',signal);assert.notEqual(a,b);
 exports.keepNativeVideoGrantOwner('two');
 assert.notEqual(await exports.requestNativeChatVideoUrl('a','two',signal),b);assert.equal(calls,3);
 const stopped=new AbortController();stopped.abort();
 await assert.rejects(exports.requestNativeChatVideoUrl('a','two',stopped.signal),/cancelada/);
});

test('iPhone composer popovers anchor above the actual writing dock rather than the viewport bottom',()=>{
 const surface=read('apps/pwa/src/features/chat/PwaChatSurface.tsx');
 const css=read('apps/pwa/src/styles/chat/chat.css');
 const anchor=surface.indexOf('<div className="chat-composer-anchor">');
 const attachments=surface.indexOf('className="chat-attachments-popover"');
 const emojis=surface.indexOf('className="chat-emojis-popover"');
 const form=surface.indexOf('<form className="chat-composer"');
 assert.ok(anchor>surface.indexOf('<PwaChatMediaQueuePreview')&&anchor<attachments&&attachments<emojis&&emojis<form);
 assert.match(surface,/<\/form>\s*<\/div>\s*<\/>/);
 assert.match(css,/\.chat-composer-anchor\{position:relative;flex:0 0 auto;min-width:0\}/);
 assert.match(css,/\.chat-attachments-popover,\.chat-emojis-popover\{position:absolute;bottom:calc\(100% \+ 12px\);left:15px/);
 assert.doesNotMatch(css,/bottom:76px/);
});
