import { existsSync, readFileSync } from 'node:fs';

const required = [
  'apps/android/App.tsx',
  'apps/android/app.json',
  'apps/pwa/src/app/App.tsx',
  'apps/pwa/public/manifest.webmanifest',
  'packages/shared/src/index.ts',
  'cloudflare/src/index.ts',
  'cloudflare/wrangler.jsonc',
  'cloudflare/package.json',
  'cloudflare/migrations/0001_foundation.sql',
  'docs/PLAN-MAESTRO.md',
];

const missing = required.filter((path) =>
  !existsSync(new URL(`../${path}`, import.meta.url)),
);

if (missing.length) {
  console.error('Missing V2 foundation files:', missing);
  process.exit(1);
}

for (const path of [
  'package.json',
  'apps/android/package.json',
  'apps/pwa/package.json',
  'cloudflare/package.json',
]) {
  JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
}

JSON.parse(
  readFileSync(new URL('../cloudflare/wrangler.jsonc', import.meta.url), 'utf8')
    .replace(/^\s*\/\/.*$/gm, ''),
);

// Enforce the layered architecture of the standalone V2 repository.
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir=fileURLToPath(new URL('../',import.meta.url));
const children=folder=>readdirSync(join(rootDir,folder)).sort();
assert.deepEqual(children('apps/pwa/src'),
 ['app','features','services','styles','vite-env.d.ts'],
 'PWA source root cannot grow parallel or legacy implementations');
// The browser entry is now a small composition; only one controller owns Chat.
const pwaEntry=readFileSync(join(rootDir,'apps/pwa/src/app/App.tsx'),'utf8');
const pwaController=readFileSync(join(rootDir,'apps/pwa/src/features/chat/usePwaChatController.ts'),'utf8');
const pwaView=readFileSync(join(rootDir,'apps/pwa/src/features/chat/PwaChatSurface.tsx'),'utf8');
const pwaMedia=readFileSync(join(rootDir,'apps/pwa/src/features/chat/usePwaChatMediaUpload.ts'),'utf8');
const pwaNavigation=readFileSync(join(rootDir,'apps/pwa/src/app/usePwaMemberNavigation.ts'),'utf8');
assert.ok(pwaEntry.split('\n').length<12,'PWA App entry must remain a tiny composition');
assert.match(pwaEntry,/usePwaChatController\(\)/);
assert.match(pwaEntry,/<PwaChatSurface ui=\{ui\}\/\>/);
assert.equal((pwaController.match(/const socket = useRef<WebSocket \| null>\(null\)/g)||[]).length,1,
 'PWA must have exactly one WebSocket owner');
assert.match(pwaController,/captureChatOfflineSnapshot\(/);
assert.match(pwaController,/saveLocalChat\(value\)/);
assert.match(pwaNavigation,/window.addEventListener\('popstate',syncBack\)/);
assert.match(pwaMedia,/uploadChatMediaBatch\(/);
const pwaHome=readFileSync(join(rootDir,'apps/pwa/src/features/home/MemberHome.tsx'),'utf8');
const pwaShell=readFileSync(join(rootDir,'apps/pwa/src/app/VisualApp.tsx'),'utf8');
assert.match(pwaShell,/const MemberHome=lazy\(/);
assert.match(pwaHome,/className="hn-home-stage"/);
assert.match(pwaHome,/MemberStories/);
assert.match(readFileSync(join(rootDir,'apps/pwa/src/features/home/TeamStoriesStrip.tsx'),'utf8'),/hn-moment-add/);
assert.match(pwaShell,/MemberProfilePanel/);
assert.match(pwaShell,/\['home','chat','calendar','repertoire','family','notices'\]/);
assert.doesNotMatch(pwaHome,/visual-welcome|visual-grid|Todo lo que necesitas/);
assert.doesNotMatch(pwaHome,/new WebSocket|startNamedChatSession|restoreNamedChatSession|saveLocalChat|fetch\(/);
assert.doesNotMatch(pwaView,/startNamedChatSession|restoreNamedChatSession|openChatSocket|saveLocalChat|new WebSocket/);

assert.deepEqual(children('apps/android'),
 ['App.tsx','app','app.json','features','google-services.json','hooks','modules','package.json','services','storage','styles','tsconfig.json'],
 'Android must keep one Expo entry and grouped modules');
assert.deepEqual(children('apps/android/modules'),['havana-app-update','havana-book-gesture','havana-private-storage','havana-video-compression']);
const bookGestureConfig=JSON.parse(readFileSync(join(rootDir,'apps/android/modules/havana-book-gesture/expo-module.config.json'),'utf8'));
assert.deepEqual(bookGestureConfig.android.modules,['expo.modules.havanabookgesture.HavanaBookGestureModule']);
const compressorConfig=JSON.parse(readFileSync(join(rootDir,'apps/android/modules/havana-video-compression/expo-module.config.json'),'utf8'));
assert.deepEqual(compressorConfig.android.modules,['expo.modules.havanavideo.HavanaVideoCompressionModule']);
// Android must retain exactly one Expo entry, one navigation owner, and one
// source of each module. Moved source files cannot survive as compatibility copies.
assert.deepEqual(children('apps/android/app'),['NativeApp.tsx','NativeMemberHome.tsx']);
assert.deepEqual(children('apps/android/features'),
 ['audio','book','calendar','chat','family','musicians','notices','profile','repertoire','shared','stories','updates']);
assert.deepEqual(children('apps/android/features/updates'),['NativeUpdateBanner.tsx','android-update-policy.ts']);
assert.deepEqual(children('apps/android/hooks'),['useNativeKeyboardVisibility.ts','useNativeMemberNavigation.ts']);
assert.deepEqual(children('apps/android/storage'),['chatPendingMedia.ts','chatPhotoCache.ts','chatStorage.ts','memberActivityCache.ts','memberAudioCache.ts','memberCatalogCache.ts','memberJpegCache.ts','privateStorage.ts','storyPhotoCache.ts']);
assert.deepEqual(children('apps/android/styles'),['chat-styles.ts']);
assert.deepEqual(children('apps/android/services'),
 ['native-calendar-live.ts','native-chat-binary-upload.ts','native-chat-r2-upload.ts','native-chat-socket.ts','native-chat-video-poster.ts']);
const expoEntry=readFileSync(join(rootDir,'apps/android/App.tsx'),'utf8');
assert.match(expoEntry,/export \{default\} from '\.\/app\/NativeApp'/);
assert.ok(expoEntry.split('\n').length<12,'Expo entry must remain a tiny loader');
const nativeEntry=readFileSync(join(rootDir,'apps/android/app/NativeApp.tsx'),'utf8');
const nativeController=readFileSync(join(rootDir,'apps/android/features/chat/useNativeChatController.ts'),'utf8');
const nativeView=readFileSync(join(rootDir,'apps/android/features/chat/NativeChatSurface.tsx'),'utf8');
const nativeNavigation=readFileSync(join(rootDir,'apps/android/hooks/useNativeMemberNavigation.ts'),'utf8');
const nativeViewport=readFileSync(join(rootDir,'apps/android/features/chat/useNativeChatViewport.ts'),'utf8');
assert.match(nativeEntry,/useNativeChatController\(\)/);
assert.match(nativeEntry,/<NativeChatSurface ui=\{ui\}\/>/);
assert.doesNotMatch(nativeView,/openNativeChatSocket|saveNativeLocalChat|startNamedChatSession|ChatConnectionTimers/);
assert.match(nativeNavigation,/BackHandler.addEventListener/);
assert.match(nativeViewport,/scheduleInitialBottom/);

assert.match(nativeController,/startNamedChatSession/);
assert.match(nativeController,/restoreNamedChatSession/);
assert.match(nativeController,/from '\.\.\/\.\.\/storage\/chatStorage'/);
assert.match(nativeView,/from '\.\.\/\.\.\/styles\/chat-styles'/);
assert.match(nativeController,/useNativeKeyboardVisibility\(activeScreen==='chat'\)/);
assert.match(readFileSync(join(rootDir,'apps/android/storage/chatStorage.ts'),'utf8'),
 /havana-v2-chat-local-v1/,'Never lose the installed Android session/drafts/outbox key');

assert.deepEqual(children('cloudflare/src'),
 ['index.ts','modules','shared'],
 'The Worker must keep a single typed entry point');

for(const name of ['calendar','chat','family','repertoire'])
 assert.ok(existsSync(join(rootDir,'apps/pwa/src/features',name)),
  'Missing PWA feature: '+name);
for(const name of ['audio','book','calendar','chat','family','musicians','notices','repertoire','stories'])
 assert.ok(existsSync(join(rootDir,'apps/android/features',name)),
  'Missing native feature: '+name);
for(const name of ['admin','audio','calendar','chat','family','notices','repertoire','stories'])
 assert.ok(existsSync(join(rootDir,'cloudflare/src/modules',name)),
  'Missing Worker domain: '+name);

// Verify all relative imports resolve and reject source modules with no active
// path from a PWA, Android or Worker entry point.
const sourceRoots=['apps/pwa/src','apps/android','cloudflare/src'];
const extensions=new Set(['.ts','.tsx','.js','.css']);
function collect(folder){
 const result=[];
 for(const name of readdirSync(join(rootDir,folder))){
  const path=folder+'/'+name;
  if(statSync(join(rootDir,path)).isDirectory())result.push(...collect(path));
  else if(extensions.has(extname(path))&&!path.endsWith('.d.ts'))result.push(path);
 }
 return result;
}
const sources=sourceRoots.flatMap(collect).sort();
const sourceSet=new Set(sources);
const imports=new Map(sources.map(s=>[s,[]]));
for(const path of sources){
 if(path.endsWith('.css'))continue;
 const code=readFileSync(join(rootDir,path),'utf8');
 // Dynamic import() is a *reachable lazy edge*, not dead source. The graph
 // must validate both eager and on-demand feature modules without treating
 // a deliberate chunk boundary as an orphaned implementation.
 const pattern=/\bfrom\s+['"](\.[^'"]+)['"]|\bimport\s+['"](\.[^'"]+)['"]|\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;
 for(const match of code.matchAll(pattern)){
  const local=match[1]||match[2]||match[3];
  const absolute=resolve(rootDir,dirname(path),local);
  const candidates=[absolute,absolute+'.ts',absolute+'.tsx',absolute+'.js',
   absolute+'.css',join(absolute,'index.ts'),join(absolute,'index.tsx'),
   ...(absolute.endsWith('.js')?[absolute.slice(0,-3)+'.ts',absolute.slice(0,-3)+'.tsx']:[])];
  const target=candidates.find(p=>existsSync(p)&&statSync(p).isFile());
  assert.ok(target,'Broken local import '+path+' -> '+local);
  const rel=relative(rootDir,target).replaceAll('\\','/');
  assert.ok(!rel.startsWith('../'),'Unapproved cross-repository import: '+path);
  if(sourceSet.has(rel))imports.get(path).push(rel);
 }
}
const entrypoints=[
 'apps/pwa/src/app/main.tsx','apps/pwa/src/app/admin-main.tsx',
 'apps/pwa/src/app/visual-main.tsx','apps/pwa/src/app/native-book-main.tsx',
 'apps/android/App.tsx','cloudflare/src/index.ts'
];
const seen=new Set(),queue=[...entrypoints];
while(queue.length){
 const current=queue.shift();
 if(seen.has(current))continue;
 assert.ok(sourceSet.has(current),'Missing V2 entry '+current);
 seen.add(current);
 queue.push(...(imports.get(current)||[]));
}
const dormant=sources.filter(path=>!seen.has(path));
assert.deepEqual(dormant,[],'Unused source files remain outside the live import graph');
console.log('HAVANA NICE V2 architecture and reachable import graph: OK');

// Shared library is an independent package. Every implementation must be
// reachable through the ONE public index (directly or through a used module).
// It was intentionally excluded from app roots, but not from architecture QA.
const shared=collect('packages/shared/src').sort();
const sharedSet=new Set(shared);
const sharedRefs=new Map(shared.map(p=>[p,[]]));
for(const path of shared){
 const content=readFileSync(join(rootDir,path),'utf8');
 for(const match of content.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]|\bimport\s+['"](\.[^'"]+)['"]/g)){
  const relImport=match[1]||match[2];
  const absolute=resolve(rootDir,dirname(path),relImport);
  const candidates=[absolute,absolute+'.ts',absolute+'.tsx',absolute+'.js',
    join(absolute,'index.ts'),
    ...(absolute.endsWith('.js')?[absolute.slice(0,-3)+'.ts',absolute.slice(0,-3)+'.tsx']:[])];
  const target=candidates.find(q=>existsSync(q)&&statSync(q).isFile());
  assert.ok(target,'Broken shared import '+path+' -> '+relImport);
  const relativePath=relative(rootDir,target).replaceAll('\\','/');
  assert.ok(sharedSet.has(relativePath),'Shared package must not import application internals: '+path);
  sharedRefs.get(path).push(relativePath);
 }
}
const sharedSeen=new Set(),sharedQueue=['packages/shared/src/index.ts'];
while(sharedQueue.length){
 const current=sharedQueue.shift();
 if(sharedSeen.has(current))continue;
 assert.ok(sharedSet.has(current),'Missing public shared source: '+current);
 sharedSeen.add(current);
 sharedQueue.push(...(sharedRefs.get(current)||[]));
}
assert.deepEqual(shared.filter(path=>!sharedSeen.has(path)),[],
 'Orphaned shared code must be deleted or exported through the canonical package index');
console.log('HAVANA NICE V2 single shared package import graph: OK');

console.log('HAVANA NICE V2 foundation structure: OK');
