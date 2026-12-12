import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('One mobile viewport policy across PWA, visual, administrator and native BOOK entrypoints',()=>{
 const entries=['main.tsx','visual-main.tsx','admin-main.tsx','native-book-main.tsx'];
 const css=read('apps/pwa/src/styles/mobile-viewport.css');
 for(const name of entries)
  assert.match(read('apps/pwa/src/app/'+name),/import '\.\.\/styles\/mobile-viewport\.css'/);
 assert.match(css,/touch-action:manipulation/);
 assert.match(css,/-webkit-text-size-adjust:100%/);
 assert.match(css,/textarea,select\{font-size:16px!important\}/);
 assert.doesNotMatch(css,/touch-action:none|overscroll-behavior:none|preventDefault\(/);
 for(const html of ['index.html','visual.html','admin.html','book.html'])
  assert.match(read('apps/pwa/'+html),/viewport-fit=cover/);
});

test('Story viewport fixes image height and moves only the small composer with Safari keyboard',()=>{
 const viewer=read('apps/pwa/src/features/stories/MemberStoryViewer.tsx');
 const style=read('apps/pwa/src/features/stories/stories.css');
 const hook=read('apps/pwa/src/features/stories/useStoryKeyboardViewport.ts');
 assert.match(viewer,/useStoryKeyboardViewport\(\)/);
 assert.match(viewer,/--hn-story-fixed-height/);
 assert.match(viewer,/--hn-story-keyboard-inset/);
 assert.match(style,/height:var\(--hn-story-fixed-height,100dvh\)/);
 assert.match(style,/bottom:var\(--hn-story-keyboard-inset,0px\)/);
 assert.match(hook,/window\.visualViewport/);
 assert.match(hook,/focusin/);
 assert.match(hook,/focusout/);
 assert.doesNotMatch(hook,/new WebSocket|localStorage|document\.body\.style\.zoom/);
});

test('Voice action hides all other actions without remounting Safari MediaRecorder',()=>{
 const panel=read('apps/pwa/src/features/stories/StoryConversationPanel.tsx');
 const styles=read('apps/pwa/src/features/stories/stories.css');
 const voice=read('apps/pwa/src/features/stories/StoryVoiceRecorder.tsx');
 assert.match(panel,/className=\{"hn-story-conversation"\+\(recording\?" is-recording":""\)\}/);
 assert.match(styles,/\.hn-story-conversation\.is-recording \.hn-story-mini-actions/);
 assert.match(styles,/\.hn-story-conversation\.is-recording \.hn-story-voice\{display:flex;justify-content:center/);
 assert.match(styles,/\.hn-story-composer\.is-recording input/);
 assert.equal((panel.match(/<StoryVoiceRecorder /g)||[]).length,1);
 assert.match(voice,/Grabando voz/);
 assert.match(voice,/Cancelar/);
 assert.match(voice,/Enviar voz/);
});

test('Only optimized private JPEGs are uploaded, at most five, target 450KB',()=>{
 const prepare=read('apps/pwa/src/features/stories/prepareStoryPhoto.ts');
 const uploader=read('apps/pwa/src/features/stories/useMemberStories.ts');
 const shared=read('packages/shared/src/member-stories.ts');
 assert.match(prepare,/const MAX_WIDTH=720,MAX_HEIGHT=2560/);
 assert.match(prepare,/Math.min\(1,MAX_WIDTH\/img.naturalWidth,MAX_HEIGHT\/img.naturalHeight\)/);
 assert.doesNotMatch(prepare,/ctx\.filter|blur\(|brightness\(/);
 assert.equal((prepare.match(/ctx\.drawImage\(/g)||[]).length,1);
 assert.match(prepare,/const output=canvas;/);
 assert.match(prepare,/output\.toBlob/);
 assert.match(prepare,/450_000/);
 assert.match(prepare,/0\.74/);
 assert.match(prepare,/0\.63,0\.53,0\.44/);
 assert.match(prepare,/canvas\.width=0;canvas\.height=0/);
 assert.match(shared,/STORY_BATCH_MAX=5/);
 assert.match(uploader,/await prepareStoryPhoto\(file\)/);
 assert.match(uploader,/uploadMyStoriesBatch\(token,images\)/);
 assert.doesNotMatch(uploader,/new WebSocket|startNamedChatSession/);
});

test('Calendar remembrance 3D uses persistent BookReader and optimized WebP, not Stories',()=>{
 const calendar=read('apps/pwa/src/features/calendar/CalendarMemories.tsx');
 const admin=read('apps/pwa/src/features/calendar/AdminCalendarMemories.tsx');
 const book=read('apps/pwa/src/features/book/BookReader.tsx');
 const story=read('apps/pwa/src/features/stories/MemberStoryViewer.tsx');
 assert.match(calendar,/BookReader edition="calendar"/);
 assert.match(admin,/optimizeBookPhoto/);
 assert.match(book,/new PageFlip/);
 assert.match(book,/autoSize:false/);
 assert.doesNotMatch(story,/PageFlip|BookReader|rotateY|page-flip/);
});

test('installed musician PWA remains portrait when an iPhone is turned sideways',()=>{
 const config=JSON.parse(read('apps/pwa/public/manifest.webmanifest'));
 const native=JSON.parse(read('apps/android/app.json'));
 const entry=read('apps/pwa/src/app/main.tsx');
 const orientation=read('apps/pwa/src/features/viewport/musician-portrait.ts');
 const css=read('apps/pwa/src/features/viewport/musician-portrait.css');
 assert.equal(config.display,'standalone');
 assert.equal(config.orientation,'portrait-primary');
 assert.equal(native.expo.orientation,'portrait');
 assert.match(entry,/import '\.\.\/features\/viewport\/musician-portrait\.css'/);
 assert.match(entry,/enableMusicianPortrait\(\)/);
 assert.doesNotMatch(read('apps/pwa/src/styles/mobile-viewport.css'),/hn-pwa-portrait-landscape/);
 assert.match(orientation,/if\(!standalone\)return/);
 assert.match(orientation,/screen\.orientation\?\.lock\?\.\('portrait-primary'\)/);
 assert.match(orientation,/if\(!\/iPhone\|iPod\/\.test\(navigator\.userAgent\)\)return/);
 assert.match(orientation,/window\.addEventListener\('orientationchange',sync\)/);
 assert.match(orientation,/document\.body\.classList\.toggle\('hn-pwa-portrait-landscape',wide\)/);
 assert.match(css,/@media \(orientation:landscape\) and \(hover:none\) and \(pointer:coarse\)/);
 assert.match(css,/body\.hn-pwa-portrait-landscape #root\{/);
 assert.match(css,/width:100dvh;height:100dvw/);
 assert.match(css,/transform:rotate\(90deg\)/);
 assert.match(css,/transform:rotate\(-90deg\)/);
 assert.match(css,/body\.hn-pwa-portrait-landscape #root \.visual-side\{display:none\}/);
 assert.match(css,/body\.hn-pwa-portrait-landscape #root \.visual-bottom-nav\{/);
 assert.match(css,/body\.hn-pwa-portrait-landscape #root \.hn-home-route \.hn-home-audio-scroll\{/);
 assert.match(css,/body\.hn-pwa-portrait-landscape > \.hn-story-overlay/);
 assert.doesNotMatch(read('apps/pwa/src/app/visual-main.tsx'),/keepMusicianAppPortrait/);
 assert.doesNotMatch(read('apps/pwa/src/app/native-book-main.tsx'),/keepMusicianAppPortrait/);
 assert.match(css,/dedicated BOOK reader owns its PageFlip geometry/);
 assert.match(css,/:has\(#root main\[aria-label="Lector HAVANA NICE"\]\) #root\{/);
 assert.match(css,/transform:none/);
 assert.equal((css.match(/\{/g)||[]).length,(css.match(/\}/g)||[]).length);
});

function storyCanvas(width,height,sizes=[120_000],options={}){
 const calls=[],encoded=[],revoked=[];
 const ctx={fillStyle:'',fillRect(...args){calls.push(['fill',...args]);},
  drawImage(_image,...args){calls.push(['draw',...args]);}};
 const canvas={width:0,height:0,getContext:()=>ctx,toBlob(callback,mime,quality){
  encoded.push({width:this.width,height:this.height,mime,quality});
  const size=sizes[Math.min(encoded.length-1,sizes.length-1)];
  callback(size===null?null:{size,type:mime});
 }};
 class Image{naturalWidth=width;naturalHeight=height;async decode(){if(options.decodeFail)throw Error('decode failed');}}
 const exports={};
 const code=ts.transpileModule(read('apps/pwa/src/features/stories/prepareStoryPhoto.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 runInNewContext(code,{exports,Image,URL:{createObjectURL:()=> 'blob:test',revokeObjectURL:u=>revoked.push(u)},
  document:{createElement:tag=>{assert.equal(tag,'canvas');return canvas;}}});
 return {prepare:()=>exports.prepareStoryPhoto({type:'image/jpeg',size:1000000}),calls,encoded,revoked,canvas};
}
test('iPhone Stories: one proportional bitmap, no duplicated backdrop, all source orientations preserved',async()=>{
 for(const [w,h,ow,oh] of [[3024,4032,720,960],[4032,3024,720,540],[1080,1920,720,1280],[1000,1000,720,720],[320,240,320,240],[500,8000,160,2560]]){
  const s=storyCanvas(w,h);
  assert.equal((await s.prepare()).type,'image/jpeg');
  assert.deepEqual(s.calls,[['fill',0,0,ow,oh],['draw',0,0,ow,oh]]);
  assert.deepEqual(s.encoded,[{width:ow,height:oh,mime:'image/jpeg',quality:0.74}]);
  assert.equal(s.canvas.width,0);assert.equal(s.canvas.height,0);assert.deepEqual(s.revoked,['blob:test']);
 }
});
test('iPhone Stories: same JPEG budget, bounded recompression, cleanup even on encoding failure',async()=>{
 const s=storyCanvas(3024,4032,[600000,510000,440000]);
 assert.equal((await s.prepare()).size,440000);
 assert.deepEqual(s.encoded.map(e=>e.quality),[0.74,0.63,0.53]);assert.equal(s.calls.filter(c=>c[0]==='draw').length,1);
 const fail=storyCanvas(3024,4032,[null]);await assert.rejects(fail.prepare(),/preparar el estado/);
 assert.equal(fail.canvas.width,0);assert.equal(fail.canvas.height,0);assert.deepEqual(fail.revoked,['blob:test']);
 const oversized=storyCanvas(3024,4032,[1600000]);await assert.rejects(oversized.prepare(),/1.5 MB/);
 assert.equal(oversized.canvas.width,0);assert.deepEqual(oversized.revoked,['blob:test']);
 const decode=storyCanvas(3024,4032,[120000],{decodeFail:true});await assert.rejects(decode.prepare(),/decode failed/);
 assert.deepEqual(decode.revoked,['blob:test']);assert.equal(decode.calls.length,0);
});
