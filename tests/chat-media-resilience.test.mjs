import {readPwaSource} from './helpers/pwa-source.mjs';
import {readNativeSource} from './helpers/native-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const read=path=>path==='apps/android/app/NativeApp.tsx'?
  readNativeSource(import.meta.url):path==='apps/pwa/src/app/App.tsx'?readPwaSource(import.meta.url):readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Pending attachments never carry across member session changes',()=>{
 const web=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const native=read('apps/android/features/chat/useNativeMediaSelection.ts');
 for(const source of [web,native]){
   assert.match(source,/const mediaOwner=useRef\(actorId\)/);
   const effect=source.match(/useLayoutEffect\(\(\)=>\{[\s\S]*?\},\[actorId\]\);/)?.[0];
   assert.ok(effect,'Each media selector must clear its transient queue on an actor change');
   assert.match(effect,/if\(mediaOwner\.current===actorId\)return/);
   assert.match(effect,/mediaOwner\.current=actorId/);
   assert.match(effect,/setSelectedMedia\(\[\]\)/);
   assert.match(effect,/setMediaError\(''\)/);
   assert.doesNotMatch(effect,/clearChatMediaDraft|clearNativePendingMedia|discardNativePendingMedia|persistQueue\(\[\]\)/);
 }
 assert.match(web,/if\(item\.selection\.uri\)URL\.revokeObjectURL\(item\.selection\.uri\)/);
 assert.match(web,/if\(item\.videoPoster\?\.url\)URL\.revokeObjectURL\(item\.videoPoster\.url\)/);
 assert.match(web,/mediaQueue\.current=\[\]/);
 assert.match(native,/selectedRef\.current=\[\]/);
 assert.match(web,/loadChatMediaDraft\(actorId\)/);
 assert.match(native,/loadNativePendingMedia\(actorId,count=>/);
});

test('Normal startup opens Home; only a push selects another module, never old media recovery',()=>{
 const web=read('apps/pwa/src/app/App.tsx');
 const native=read('apps/android/app/NativeApp.tsx');
 const webPicker=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const nativePicker=read('apps/android/features/chat/useNativeMediaSelection.ts');
  assert.match(web,/const \[activeScreen,setActiveScreen\]=useState<MemberScreen>\(/);
  assert.match(web,/memberNoticeDestination\(new URLSearchParams\(window\.location\.search\)\.get\('push'\)\)/);
  assert.match(read('packages/shared/src/member-notifications.ts'),/return 'home'/);
  assert.match(web,/havana-push-open/);
 assert.match(native,/const \[activeScreen,setActiveScreen\]=useState<MemberScreen>\('home'\)/);
 assert.doesNotMatch(web,/readChatReturnIntent|writeChatReturnIntent|chat-media-return/);
 assert.doesNotMatch(webPicker,/onCameraLaunch|setActiveScreen/);
 assert.match(webPicker,/picker\.click\(\)/);
 assert.match(webPicker,/loadChatMediaDraft\(actorId\)/);
 assert.match(nativePicker,/loadNativePendingMedia\(actorId,count=>/);
 assert.doesNotMatch(nativePicker,/setSelectedMedia\(\[\.\.\.saved\]\);onRecovered\(\)/);
 assert.match(nativePicker,/if\(recovered&&active\)onRecovered\(\)/);
});
test('PWA selection protects original photos in a separate short-lived draft',()=>{
 const picker=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const store=read('apps/pwa/src/features/chat/chat-media-draft.ts');
 const app=read('apps/pwa/src/app/App.tsx');
 assert.match(picker,/loadChatMediaDraft\(actorId\)/);
 assert.match(picker,/saveChatMediaDraft\(actorId,records\)/);
 assert.match(picker,/persistChain\.current=persistChain\.current\.catch/);
 assert.match(picker,/new File\(\[file\],name,\{type:mime/);
 assert.match(picker,/confirmUploadedMedia=\(id:string\)=>/);
 assert.match(store,/80\*1024\*1024/);
 assert.match(store,/const TTL_MS=24\*60\*60\*1000/);
 assert.match(store,/record\.actorId!==actorId/);
 assert.match(store,/record\.items\.some/);
 assert.match(store,/store\.delete\(KEY\)/);
 assert.match(app,/confirmUploadedMedia\(item\.id\)/);
 assert.match(app,/uploadChatFile\(session,item\.file,item\.selection\.kind,onSent,item\.id,/);
 assert.doesNotMatch(store,/localStorage\.setItem|saveLocalChat\(|session\.token/);
});

test('Native recovers Android picker after Activity destruction and isolates originals',()=>{
 const hook=read('apps/android/features/chat/useNativeMediaSelection.ts');
 const native=read('apps/android/app/NativeApp.tsx');
 const store=read('apps/android/storage/chatPendingMedia.ts');
 assert.match(hook,/ImagePicker\.getPendingResultAsync\(\)/);
 assert.match(hook,/onRecovered\(\)/);
 assert.match(native,/onRecovered:\(\)=>setActiveScreen\('chat'\)/);
 assert.match(hook,/preserveNativePendingMedia\(live,existingBytes\)/);
 assert.ok(hook.indexOf('setSelectedMedia([...selectedRef.current]);setMediaError')<hook.indexOf('await preserveNativePendingMedia(live,existingBytes)'));
 assert.match(hook,/stagingChain.current=stagingChain.current.catch/);
 assert.match(hook,/pickGeneration.current===generation/);
 assert.match(hook,/AppState.addEventListener\('change'/);
 assert.match(hook,/if\(!current\(\)\|\|accepted\)return/);
 assert.match(hook,/loadNativePendingMedia\(actorId,count=>/);
 assert.match(store,/new File\(Paths\.document,PREFIX\+id\+extension\)/);
 assert.match(store,/await new File\(item\.uri\)\.copy\(destination\)/);
 assert.match(store,/function removeStagedFile\(item:PendingNativeChatMedia\)\{\s*if\(isNativePendingStaged\(item\)\)try\{const file=new File\(item\.uri\);if\(file\.exists\)file\.delete\(\)/);
 assert.match(store,/return item\.uri\.startsWith\(root\+PREFIX\)/);
 assert.match(store,/item\.posterUri===root\+PREFIX\+item\.id\+'-poster\.jpg'/);
 assert.doesNotMatch(store,/Date.now\(\)-data.updatedAt>TTL/);
 assert.match(store,/pruneExpiredNativeChatStaging\(protectedUris\)/);
 assert.match(store,/protectedUris.has\(entry.uri\)/);
 assert.match(hook,/persist\(selectedRef.current,\(\)=>\{[\s\S]*?if\(removed\)discardNativePendingMedia\(removed\)/);
 assert.match(store,/data\.actorId!==actorId/);
 assert.match(native,/confirmUploadedMedia\(item\.id\)/);
});

test('Retry keeps exactly one media message ID across app restart',()=>{
 const pwaUploader=read('apps/pwa/src/services/chat-media-upload.ts');
 const nativeUploader=read('apps/android/services/native-chat-r2-upload.ts');
 const picker=read('apps/android/features/chat/useNativeMediaSelection.ts');
 assert.match(pwaUploader,/let id=stableId\?\?savedIds\.get\(file\)/);
 assert.match(nativeUploader,/const id=stable\?picked\.id:/);
 assert.match(picker,/const newMediaSelectionId=\(\)=> 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'/);
 for(const source of [pwaUploader,nativeUploader]){
   assert.match(source,/\/send/);
   assert.match(source,/\/complete/);
 }
});

test('Photo Chat keeps sharp cached previews and one shared progressive fullscreen viewer',()=>{
 const web=read('apps/pwa/src/features/chat/ChatMediaView.tsx');
 const hook=read('apps/pwa/src/features/chat/useChatMediaPreview.ts');
 const thumb=read('apps/pwa/src/features/chat/chat-photo-preview.ts');
 const viewer=read('apps/pwa/src/features/chat/ChatMediaGallery.tsx');
 const grant=read('apps/pwa/src/features/chat/chat-media-grant.ts');
 const css=read('apps/pwa/src/styles/chat/chat.css');
 assert.match(web,/useChatMediaPreview\(media,token\)/);
 assert.match(web,/onClick=\{\(\)=>onOpen\(media\.assetId\)\}/);
 assert.match(hook,/fetchChatPhotoThumbnail\(signed,controller\.signal\)/);
 assert.match(hook,/IntersectionObserver/);
 assert.match(hook,/rootMargin:'900px'/);
 assert.doesNotMatch(hook,/setVisible|videoGrant|videoRequest/);
 assert.match(hook,/URL\.revokeObjectURL\(previewUrl\)/);
 assert.match(thumb,/CHAT_PREVIEW_LONG_EDGE=1440/);
 assert.match(thumb,/CHAT_PREVIEW_JPEG_QUALITY=\.92/);
 assert.match(thumb,/CHAT_PREVIEW_MAX_ACTIVE=2/);
 assert.match(thumb,/canvas\.toBlob/);
 assert.match(thumb,/originalType==='image\/png'\?'image\/png':'image\/jpeg'/);
 assert.match(viewer,/requestChatMediaUrl\(media\.assetId,token,abort\.signal\)/);
 assert.match(viewer,/URL\.revokeObjectURL\(objectUrl\)/);
 assert.match(viewer,/const showing=loaded\?url:cover/);
 assert.match(grant,/Authorization:'Bearer '\+token/);
 assert.match(css,/\.chat-media-queue-items\{max-height:190px/);
 assert.doesNotMatch(css,/\.chat-media-hidden-input\{display:none/);
});

test('Busy upload cannot remove originals; failed sends keep their queue',()=>{
 const web=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const native=read('apps/android/features/chat/useNativeMediaSelection.ts');
 const app=read('apps/pwa/src/app/App.tsx');
 const expo=read('apps/android/app/NativeApp.tsx');
 const webPreview=read('apps/pwa/src/features/chat/PwaChatMediaQueuePreview.tsx');
 const nativePreview=read('apps/android/features/chat/NativeChatMediaQueuePreview.tsx');
 assert.match(web,/if\(uploadBusy\.current\)return/);
 assert.match(native,/if\(uploadBusy\.current\)return/);
 assert.match(webPreview,/disabled=\{mediaUploading\}/);
 assert.match(nativePreview,/disabled=\{mediaUploading\}/);
 assert.match(app,/catch\(e\)\{\s*setMediaError\(/);
 assert.match(expo,/catch\(e\)\{\s*if\(current\(\)\)setMediaError\(/);
 assert.match(expo,/if\(!current\(\)\)return;\s*confirmMediaMessage\(media,result\.seq\);\s*confirmUploadedMedia\(item\.id\)/);
 assert.doesNotMatch(expo,/mediaUploadBusy\.current=false;[^\n]*setSelectedMedia\(\[\]\)/);
 assert.doesNotMatch(app,/mediaUploadBusy\.current=false;setMediaUploading\(false\);setSelectedMedia\(\[\]\)/);
});

test('PWA upload ref exists before media selection hook executes',()=>{
 const app=read('apps/pwa/src/app/App.tsx');
 const declaration=app.indexOf('const mediaUploadBusy=useRef(false)');
 const picker=app.indexOf('usePwaMediaSelection({');
 assert.equal(declaration>=0,true);
 assert.equal(picker>declaration,true);
 assert.equal(app.indexOf('const mediaUploadBusy=useRef(false)',declaration+1),-1);
});

test('PWA keeps a private, bounded preview cache and never stores signed grants',()=>{
 const read=path=>path==='apps/pwa/src/app/App.tsx'?readPwaSource(import.meta.url):readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const hook=read('apps/pwa/src/features/chat/useChatMediaPreview.ts');
 const cache=read('apps/pwa/src/features/chat/chat-photo-thumbnail-cache.ts');
 assert.match(hook,/peekChatPhotoPreview\(token,media\)/);
 assert.match(hook,/loadChatPhotoPreview\(token,media\)/);
 assert.match(hook,/storeChatPhotoPreview\(token,media,thumbnail\)/);
 assert.ok(hook.indexOf('loadChatPhotoPreview(token,media)')<
   hook.indexOf('requestChatMediaUrl(media.assetId,token,controller.signal)'));
 assert.match(hook,/URL\.revokeObjectURL\(previewUrl\)/);
 assert.match(cache,/crypto\.subtle\.digest\('SHA-256'/);
 assert.match(cache,/CHAT_PREVIEW_DISK_LIMIT_BYTES=128\*1024\*1024/);
 assert.match(cache,/CHAT_PREVIEW_TTL_MS=14\*24\*60\*60\*1000/);
 assert.doesNotMatch(cache,/localStorage|sessionStorage|remoteUrl|grantUrl/);
});

test('a PWA sender reuses its local photo without changing video or R2 transport',()=>{
 const src=read('apps/pwa/src/app/App.tsx');
 assert.match(src,/if\(item\.selection\.kind==='photo'\)/);
 assert.match(src,/createChatPhotoThumbnail\(item\.file\)/);
 assert.match(src,/storeChatPhotoPreview\(session\.token,/);
 assert.match(src,/return uploadChatFile\(session,item\.file,item\.selection\.kind,onSent,item\.id,/);
 assert.doesNotMatch(src,/uploadChatFile\(session,thumb/);
});

test('iPhone videos obtain full playback grants only from the opened gallery',()=>{
 const media=read('apps/pwa/src/features/chat/ChatMediaView.tsx');
 const preview=read('apps/pwa/src/features/chat/useChatMediaPreview.ts');
 const gallery=read('apps/pwa/src/features/chat/ChatMediaGallery.tsx');
 const css=read('apps/pwa/src/styles/chat/chat.css');
 assert.match(media,/onClick=\{\(\)=>onOpen\(media\.assetId\)\}/);
 assert.match(media,/hn-photo-placeholder/);
 assert.match(media,/hn-chat-video-cover/);
 assert.match(gallery,/preload="metadata"/);
 assert.match(gallery,/<video key=\{url\} src=\{url\} preload="metadata" playsInline controls\b/);
 assert.match(gallery,/onError=\{\(\)=>\{if\(local&&remote\)\{setLocal\(false\);setUrl\(remote\);\}else setError\('Este video no puede reproducirse en Safari con su formato actual\.'\);\}\}/);
 assert.match(gallery,/requestChatMediaUrl\(media\.assetId,token,abort\.signal\)/);
 assert.doesNotMatch(preview,/videoGrant|videoRequest|setVisible/);
 assert.match(css,/\.hn-chat-image-button\{position:relative;display:block;aspect-ratio:1\/1/);
 assert.match(css,/\.hn-chat-video-cover\{width:100%;aspect-ratio:16\/9/);
 assert.match(css,/\.chat-messages\{-webkit-overflow-scrolling:touch;overflow-anchor:none;touch-action:pan-y\}/);
});

test('iPhone photo preparation is visible and isolated across actor switches',()=>{
 const picker=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const app=read('apps/pwa/src/app/App.tsx');
 const view=read('apps/pwa/src/features/chat/PwaChatMediaQueuePreview.tsx');
 const backend=read('cloudflare/src/modules/chat/chat-media.js');
 assert.match(picker,/photoEncodeTasks\.current\.clear\(\)/);
 assert.match(picker,/setPhotoPreparing\(true\)/);
 assert.match(picker,/setPhotoPreparing\(\[\.\.\.photoEncodeTasks\.current\.keys\(\)\]\.some/);
 assert.match(app,/photoPreparing=\{photoPreparing\}/);
  assert.match(view,/photoPreparing\?'Preparando fotos/);
 assert.match(backend,/\['image\/webp','photo'\]/);
 assert.match(backend,/existing\.size_bytes!==size\|\|existing\.mime_type!==data\.mimeType/);
});

test('shared photo gallery displays cached cover before remote image decode',()=>{
 const media=read('apps/pwa/src/features/chat/ChatMediaView.tsx');
 const viewer=read('apps/pwa/src/features/chat/ChatMediaGallery.tsx');
 const css=read('apps/pwa/src/styles/chat/chat.css');
 assert.match(media,/className="hn-chat-photo"/);
 assert.match(viewer,/const showing=loaded\?url:cover/);
 assert.match(viewer,/peekChatPhotoPreview\(token,media\)/);
 assert.match(viewer,/URL\.createObjectURL\(blob\)/);
 assert.match(css,/\.hn-chat-image-button\{aspect-ratio:auto;background:transparent\}/);
});

test('encoder deadline freezes late results before R2 upload starts',()=>{
 const picker=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const app=read('apps/pwa/src/app/App.tsx');
 assert.match(picker,/Promise\.race\(\[/);
 assert.match(picker,/setTimeout\(resolve,1500\)/);
 assert.match(picker,/photoEncodeFrozen\.current\.add\(id\)/);
 assert.match(picker,/photoEncodeFrozen\.current\.has\(item\.id\)/);
 assert.match(picker,/if\(deadline!==null\)clearTimeout\(deadline\)/);
 assert.match(picker,/photoEncodeFrozen\.current\.clear\(\)/);
 assert.match(app,/await waitForMediaPreparation\(\)/);
 assert.ok(app.indexOf('await waitForMediaPreparation()')<
   app.indexOf('await uploadChatMediaBatch([...mediaQueue.current]'));
});

test('photo encoding has one reset path on identity rotation and queue cancellation',()=>{
 const source=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 assert.match(source,/const resetPhotoPreparation=\(\)=>\{/);
 assert.match(source,/photoEncodeTasks\.current\.clear\(\)/);
 assert.match(source,/photoEncodeFrozen\.current\.clear\(\)/);
 assert.match(source,/photoEncodeChain\.current=Promise\.resolve\(\)/);
 assert.match(source,/mediaOwner\.current=actorId;\s*lastPhotoDraftKey\.current=null;\s*resetPhotoPreparation\(\)/);
 assert.match(source,/const clearSelectedMedia=\(\)=>\{[\s\S]*?resetPhotoPreparation\(\)/);
 assert.match(source,/actorRef\.current!==owner\|\|!mediaQueue\.current\.includes\(item\)/);
});

test('photo preview remains mounted through iPhone scroll instead of unloading on visibility',()=>{
 const hook=read('apps/pwa/src/features/chat/useChatMediaPreview.ts');
 const follow=read('apps/pwa/src/features/chat/useChatScrollAnchor.ts');
 assert.match(hook,/setPhotoRequested\(true\)/);
 assert.match(hook,/observer\.disconnect\(\);\s*setPhotoRequested\(true\)/);
 assert.match(hook,/rootMargin:'900px'/);
 assert.match(hook,/media\.kind!=='photo'\|\|!photoRequested/);
 assert.doesNotMatch(hook,/if\(!visible\)\{\s*setPreview\(''\)/);
 assert.match(hook,/URL\.revokeObjectURL\(previewUrl\)/);
 assert.match(follow,/if\(stickToLatest\.current&&!userScrollGesture\.current&&!touchActive\)/);
 assert.match(follow,/setTimeout\(\(\)=>\{\s*settleTimer=null;\s*userScrollGesture\.current=false;/);
 assert.match(follow,/\},420\)/);
});

test('iPhone queues original videos without five decoders or MOV copies in IndexedDB',()=>{
 const picker=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const queue=read('apps/pwa/src/features/chat/PwaChatMediaQueuePreview.tsx');
 const draft=read('apps/pwa/src/features/chat/chat-media-draft.ts');
 const uploader=read('apps/pwa/src/services/chat-media-upload.ts');
 const batch=read('packages/shared/src/chat-media-batch.ts');
 assert.doesNotMatch(queue,/<video\b/);
 assert.match(queue,/className="chat-video-file-icon"/);
 assert.match(picker,/const uri=kind==='photo'\?URL\.createObjectURL\(file\):''/);
 assert.match(picker,/queue\.filter\(item=>item\.selection\.kind==='photo'\)\.map\(toStored\)/);
 assert.match(picker,/lastPhotoDraftKey\.current===key/);
 assert.match(draft,/const photos=items\.filter\(item=>item\.kind==='photo'\)/);
 assert.match(draft,/record\.items\.filter\(item=>item\.kind==='photo'\)/);
 assert.match(uploader,/file\.slice\(start,Math\.min\(file\.size,start\+partSize\),file\.type\)/);
 assert.match(batch,/for\(const item of items\)/);
 assert.doesNotMatch(picker,/VideoEncoder|MediaRecorder|ffmpeg|transcod/);
});

test('video JPEG posters use one isolated decoder, same private R2 grant and scroll-safe cover',()=>{
 const maker=read('apps/pwa/src/features/chat/chat-video-poster.ts');
 const pick=read('apps/pwa/src/features/chat/usePwaMediaSelection.ts');
 const queue=read('apps/pwa/src/features/chat/PwaChatMediaQueuePreview.tsx');
 const upload=read('apps/pwa/src/services/chat-media-upload.ts');
 const media=read('apps/pwa/src/features/chat/ChatMediaView.tsx');
 const hook=read('apps/pwa/src/features/chat/useChatMediaPreview.ts');
 const backend=read('cloudflare/src/modules/chat/chat-media.js');
 const root=read('cloudflare/src/index.ts');
 const grant=read('apps/pwa/src/features/chat/chat-media-grant.ts');
 const css=read('apps/pwa/src/styles/chat/chat.css');
 assert.match(maker,/VIDEO_POSTER_MAX_EDGE=640/);
 assert.match(maker,/VIDEO_POSTER_MAX_BYTES=256\*1024/);
 assert.match(maker,/extractPoster\(url,false,2400,signal\)/);
 assert.match(maker,/setTimeout\(\(\)=>finish\(null\),timeoutMs\)/);
 assert.match(maker,/decoderTail=task.catch/);
 assert.match(maker,/URL\.revokeObjectURL\(url\)/);
 assert.match(pick,/posterChain\.current=posterChain\.current\.catch/);
 assert.match(pick,/prepareVideoPoster\(item,actorId\)/);
  assert.match(queue,/item\.videoPoster\.url/);
 assert.doesNotMatch(queue,/<video\b/);
 assert.match(upload,/posterUploaded=false/);
 assert.match(upload,/base\+id\+'\/poster'/);
 assert.match(media,/className="hn-chat-video-poster"/);
 assert.match(hook,/fetch\(chatVideoPosterUrl\(grant\)/);
 assert.match(hook,/peekChatPhotoPreview\(token,media\)/);
 assert.match(grant,/url\.pathname=url\.pathname\.slice\(0,-4\)\+'poster'/);
 assert.match(backend,/CHAT_VIDEO_POSTER_MAX_BYTES=256\*1024/);
 assert.match(backend,/row\.sender_id!==session\.actorId/);
 assert.match(backend,/chat_media_grants g/);
 assert.match(root,/match\[2\]==='poster'/);
 assert.match(css,/\.hn-chat-video-poster\{/);
});


test('Large Android videos enter the queue only after a verified durable native copy',()=>{
 const picker=read('apps/android/features/chat/useNativeMediaSelection.ts');
 const store=read('apps/android/storage/chatPendingMedia.ts');
 const surface=read('apps/android/features/chat/NativeChatSurface.tsx');
 const stage=store.slice(store.indexOf('export async function stageNativePendingVideo'),store.indexOf('export async function preserveNativePendingMedia'));
 assert.doesNotMatch(picker,/File\.pickFileAsync/);
 assert.match(picker,/ImagePicker.launchImageLibraryAsync\(options\)/);
 assert.match(picker,/kind==='photo'\?\['images'\]:\['videos'\]/);
 assert.match(picker,/defaultTab:'photos' as const,legacy:false/);
 assert.match(picker,/if\(kind==='video'\|\|!Number.isSafeInteger\(sizeBytes\)/);
 assert.match(picker,/const protectedItem=await stageNativePendingVideo\(item,current\)/);
 assert.match(picker,/staged.push\(protectedItem\)/);
 assert.ok(picker.indexOf('await preparation;')<picker.indexOf('selectedRef.current=[...selectedRef.current,...additions]'));
 assert.match(picker,/if\(!current\(\)\)throw Error\('Selección cancelada\.'\)/);
 assert.match(picker,/for\(const item of staged\)if\(item.kind==='video'\)discardNativePendingMedia\(item\)/);
 assert.match(stage,/Paths.availableDiskSpace<\(ownedPickerCopy\?0:item.sizeBytes\)\+VIDEO_FREE_SPACE_RESERVE/);
 assert.match(stage,/if\(ownedPickerCopy\)await source.move\(destination\)/);
 assert.match(stage,/await source.copy\(destination\)/);
 assert.match(stage,/destination.size!==item.sizeBytes/);
 assert.match(stage,/return \{\.\.\.item,uri:destination.uri\}/);
 assert.match(stage,/if\(destination.exists\)destination.delete\(\)/);
 assert.doesNotMatch(stage,/COPY_BUDGET|readBytes|base64|transcod|source.delete/);
 assert.match(store,/items.filter\(item=>item.kind==='photo'&&isNativePendingStaged\(item\)\)/);
 assert.match(surface,/!editing&&mediaPicking&&selectedMedia.length>0/);
});

test('iPhone preview disk writes are encrypted and recently viewed entries are retained first',()=>{
 const cache=read('apps/pwa/src/features/chat/chat-photo-thumbnail-cache.ts');
 assert.match(cache,/crypto\.subtle\.encrypt\(\{name:'AES-GCM',iv\}/);
 assert.match(cache,/crypto\.subtle\.decrypt\(\{name:'AES-GCM',iv:record\.iv\}/);
 assert.match(cache,/put\(\{payload,iv,mime:blob\.type,storedAt:Date\.now\(\)\}/);
 assert.doesNotMatch(cache,/put\(\{blob,storedAt/);
 assert.match(cache,/entries\.sort\(\(a,b\)=>b\.lastUsed-a\.lastUsed\)/);
 assert.match(cache,/if\(record\.blob\)void storeChatPhotoPreview/);
});

test('ABC: native pending media survives 30 days, protects referenced originals/posters and never treats damaged manifests as empty',async()=>{
 const code=ts.transpileModule(read('apps/android/storage/chatPendingMedia.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const root='file:///document',prefix=root+'/hn-v2-chat-pending-',age=30*86400000;
 const uri=prefix+'photo.jpg',poster=prefix+'id-poster.jpg',orphan=prefix+'old.jpg';
 const files=new Map([[uri,100],[poster,50],[orphan,10],[root+'/unrelated.jpg',123]]);
 class File{
  constructor(path,name){this.uri=name===undefined?path:path.uri+'/'+name;}
  get name(){return this.uri.split('/').at(-1);}
  get exists(){return files.has(this.uri);}
  get size(){return files.get(this.uri)||0;}
  get modificationTime(){return Date.now()-age;}
  delete(){files.delete(this.uri);}
 }
 const document={uri:root,list:()=>[...files.keys()].map(uri=>new File(uri))};
 const row={actorId:'member:fer',updatedAt:Date.now()-age,items:[{id:'id',uri,posterUri:poster,kind:'photo',sizeBytes:100}]};
 let raw=JSON.stringify(row),writes=0;
 const storage={getItem:async()=>raw,setItem:async(_key,v)=>{raw=v;writes++;},removeItem:async()=>{raw=null;writes++;}};
 const exports={};runInNewContext(code,{exports,Date,Number,Set,Map,JSON,Error,require:n=>n==='expo-file-system'?{File,Paths:{document}}:n==='expo-sqlite/kv-store'?{__esModule:true,default:storage}:{CHAT_MEDIA_MAX_PER_SEND:5,validateChatMediaSelection:()=>null}});
 const api=exports;
 assert.equal((await api.loadNativePendingMedia('member:other')).length,0);
 assert.ok(files.has(uri)&&files.has(orphan));assert.equal(writes,0);
 assert.equal((await api.loadNativePendingMedia('member:fer'))[0].uri,uri);
 assert.ok(files.has(uri)&&files.has(poster)&&files.has(root+'/unrelated.jpg'));
 assert.equal(files.has(orphan),false);assert.equal(writes,0);
 files.set(uri,99);let missing=0;
 assert.equal((await api.loadNativePendingMedia('member:fer',n=>{missing=n;})).length,0);
 assert.equal(missing,1);assert.equal(writes,0);assert.ok(files.has(uri));
 raw='broken';await assert.rejects(api.loadNativePendingMedia('member:fer'),/leer la selección/);
 assert.equal(writes,0);assert.ok(files.has(uri));
});

test('ABC native multipart restart is bounded, explicit and retains the original ID and scheduler',()=>{
 const source=read('apps/android/services/native-chat-r2-upload.ts');
 assert.match(source,/if\(state.restartRequired\|\|state.ready\)throw new MultipartRestartRequired/);
 assert.match(source,/if\(firstError instanceof MultipartRestartRequired&&recoveryAttempt===0\)/);
 assert.match(source,/return prepareNativeChatFile\(session,picked,onProgress,ownerSignal,1\)/);
 assert.match(source,/await Promise.all\(Array.from\(\{length:Math.min\(4,total\)\},consume\)\)/);
 assert.match(source,/const id=stable\?picked.id:/);
});
