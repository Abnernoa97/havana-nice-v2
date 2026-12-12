import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Android memories open the SAME approved BOOK inline on accordion expansion',()=>{
 const cal=read('apps/android/features/calendar/NativeCalendar.tsx');
 const book=read('apps/android/features/book/NativeBook.tsx');
 const pwa=read('apps/pwa/src/features/calendar/CalendarAccordion.tsx');
 assert.match(cal,/<NativeBook embedded token=\{token\}/);
 assert.match(cal,/open===item.id/);
 assert.doesNotMatch(cal,/Abrir recuerdo con efecto BOOK|setArchive\(/);
 assert.match(book,/return embedded\?reader:<Modal/);
 assert.match(book,/source=\{\{uri:READER\}\}/);
 assert.match(book,/bookContextDeliveryScript\(nativeContext\)/);
 assert.match(pwa,/<CalendarMemories token=\{token\}/);
});

test('Android story safe space and explicit five-photo navigation do not alter BOOK',()=>{
 const story=read('apps/android/features/stories/NativeStoryViewer.tsx');
 const home=read('apps/android/app/NativeMemberHome.tsx');
 assert.match(story,/paddingBottom:Platform.OS==='android'\?48:0/);
 assert.match(story,/Ver foto '\+\(i\+1\)/);
 assert.match(story,/setPosition\(i\)/);
 assert.match(story,/Foto siguiente/);
 assert.match(story,/Foto anterior/);
 assert.match(home,/StatusBar.currentHeight/);
 assert.doesNotMatch(story,/WebView|PageFlip/);
});

test('Android uses the same single Chat reaction method for bubble, badge and context menu',()=>{
 const timeline=read('apps/android/features/chat/NativeChatTimeline.tsx');
 const surface=read('apps/android/features/chat/NativeChatSurface.tsx');
 assert.match(timeline,/onQuickReact\(message,emoji as ChatEmoji/);
 assert.match(timeline,/Elegir reacción para mensaje/);
 assert.match(surface,/const reactWithEffect=/);
 assert.match(surface,/onQuickReact=\{reactWithEffect\}/);
 assert.match(surface,/onReact=\{reactWithEffect\}/);
 assert.doesNotMatch(timeline+surface,/new WebSocket\(|startNamedChatSession\(/);
});

test('Both notification tabs use one authenticated contract and the existing Familia signal',()=>{
 const native=read('apps/android/features/notices/NativeNotices.tsx');
 const pwa=read('apps/pwa/src/features/notices/MemberNotices.tsx');
 const contract=read('packages/shared/src/member-notifications.ts');
 const worker=read('cloudflare/src/index.ts');
 const handler=read('cloudflare/src/modules/notices/member-notifications.js');
 assert.match(read('apps/android/app/NativeMemberHome.tsx'),/<NativeNotices activity=\{activity\} push=\{push\} scope="admin" token=\{token\}\/>/);
 assert.match(read('apps/pwa/src/app/VisualApp.tsx'),/<MemberNotices activity=\{activity\} scope="admin" token=\{token\}\/>/);
 const inboxHook=read('apps/android/features/notices/useNativeUnreadNotices.ts');
 assert.match(inboxHook,/getMemberNotices\(token,API,signal\)/);
 assert.match(inboxHook,/markMemberNoticesRead\(token,id,API,scope\)/);
 assert.doesNotMatch(native+inboxHook,/openFamilyRealtime|new WebSocket/);
 assert.match(read('apps/android/features/profile/useNativeMemberProfile.ts'),/openFamilyRealtime\(token,false/);
 assert.match(read('apps/pwa/src/features/notices/usePwaUnreadNotices.ts'),/getMemberNotices\(token,API,signal\)/);
 assert.match(read('apps/pwa/src/features/profile/usePwaMemberProfiles.ts'),/useFamilyLive\(token,false/);
 assert.match(contract,/\/api\/notices\/read/);
 assert.match(worker,/handleMemberNotices\(request,env,url,origin,verifySession\)/);
 assert.match(handler,/WHERE n.recipient_id=\?/);
 assert.match(handler,/WHERE id=\? AND recipient_id=\?/);
 assert.doesNotMatch(native+pwa+handler,/startNamedChatSession|restoreNamedChatSession|new D1Database|sendPushNotification/);
});

const noticeStoreExports={};
runInNewContext(ts.transpileModule(read('packages/shared/src/member-notice-inbox.ts'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText,{exports:noticeStoreExports,AbortController,Date,Error});
const {createMemberNoticeInbox:createNativeNoticeInbox}=noticeStoreExports;
const noticeData=unread=>({items:[],unread});
test('One inbox supplies warm reopens and concurrent badge/bandeja refreshes',async()=>{
 let now=100,calls=0,resolve;
 const store=createNativeNoticeInbox(()=>{calls++;return new Promise(r=>{resolve=r;});},async()=>{},()=>false,()=>now);
 store.setActive(true);
 const first=store.refresh(),second=store.refresh();
 assert.equal(first,second);await Promise.resolve();assert.equal(calls,1);
 resolve(noticeData(8));await first;
 for(let i=0;i<20;i++)await store.refresh();
 assert.equal(calls,1);assert.equal(store.getSnapshot().inbox.unread,8);
 now+=30_001;const next=store.refresh();await Promise.resolve();resolve(noticeData(9));await next;
 assert.equal(calls,2);assert.equal(store.getSnapshot().inbox.unread,9);
});
test('Server read confirmation updates one authoritative badge and ignores old GET',async()=>{
 let calls=0,resolve,writes=0;
 const store=createNativeNoticeInbox(async()=>{
  calls++;if(calls===1)return new Promise(r=>{resolve=r;});
  return noticeData(0);
 },async()=>{writes++;},()=>false);
 store.setActive(true);
 const old=store.refresh();await Promise.resolve();
 const marking=store.mark('id');await Promise.resolve();
 resolve(noticeData(8));await old;await marking;
 assert.equal(calls,2);assert.equal(writes,1);assert.equal(store.getSnapshot().inbox.unread,0);
 assert.equal(store.getSnapshot().marking,false);
});
test('Inactive inbox aborts reads and cannot commit an old session response',async()=>{
 let resolve,signal;
 const store=createNativeNoticeInbox(s=>{signal=s;return new Promise(r=>{resolve=r;});},async()=>{},()=>false);
 store.setActive(true);const old=store.refresh();await Promise.resolve();
 store.setActive(false);assert.equal(signal.aborted,true);
 resolve(noticeData(20));await old;assert.equal(store.getSnapshot().inbox,null);
 const other=createNativeNoticeInbox(async()=>noticeData(1),async()=>{},()=>false);
 other.setActive(true);await other.refresh();assert.equal(other.getSnapshot().inbox.unread,1);
});
test('Network failure retains known unread count but authorization error clears private inbox',async()=>{
 let mode=0;
 const store=createNativeNoticeInbox(async()=>{
  if(mode===1)throw Error('network');
  if(mode===2)throw Error('401');
  return noticeData(5);
 },async()=>{},error=>error.message==='401');
 store.setActive(true);await store.refresh();
 mode=1;await store.refresh(true);assert.equal(store.getSnapshot().inbox.unread,5);
 mode=2;await store.refresh(true);assert.equal(store.getSnapshot().inbox,null);
});
test('Read taps serialize distinct IDs, deduplicate repeated taps and preserve confirmed counts',async()=>{
 const writes=[],resolvers=[];
 const store=createNativeNoticeInbox(async()=>noticeData(6),id=>{writes.push(id);return new Promise(r=>{resolvers.push(r);});},()=>false);
 store.setActive(true);await store.refresh();
 const first=store.mark('one'),second=store.mark('two');
 assert.equal(store.mark('one'),first);assert.equal(writes.length,1);
 resolvers.shift()();await first;
 assert.equal(writes.length,2);assert.equal(writes[1],'two');
 resolvers.shift()();await second;assert.equal(store.getSnapshot().inbox.unread,6);
 const failed=createNativeNoticeInbox(async()=>noticeData(7),async()=>{throw Error('no');},()=>false);
 failed.setActive(true);await failed.refresh();await failed.mark();
 assert.equal(failed.getSnapshot().inbox.unread,7);assert.equal(failed.getSnapshot().error,'no');
});
test('Native foreground inbox owns one polling loop, no push changes or screen fetches',()=>{
 const hook=read('apps/android/features/notices/useNativeUnreadNotices.ts');
 const view=read('apps/android/features/notices/NativeNotices.tsx');
 const home=read('apps/android/app/NativeMemberHome.tsx');
 assert.match(home,/memberNoticeSection\(activity\.inbox,'admin'\)/);
 assert.match(home,/<NativeNotices activity=\{activity\} push=\{push\} scope="admin" token=\{token\}\/>/);
 assert.match(hook,/useMemo\(\(\)=>createNativeNoticeInbox/);
 assert.match(hook,/const update=\(state:string\|null\|undefined\)=>/);
 assert.match(hook,/store\.setActive\(state==='active'\)/);
 assert.match(hook,/getMemberNotices\(token,API,signal\)/);
 assert.match(hook,/store\.setActive\(false\);listener\.remove\(\);if\(fallback!==null\)clearInterval\(fallback\)/);
 assert.match(hook,/if\(fallback!==null\)\{clearInterval\(fallback\);fallback=null;\}/);
 assert.match(hook,/if\(state==='active'\)\{\s*void store.refresh\(true\);\s*fallback=setInterval/);
 assert.equal((hook.match(/setInterval\(/g)||[]).length,1);
 assert.doesNotMatch(view,/getMemberNotices|markMemberNoticesRead|openFamilyRealtime|setInterval|useEffect/);
 assert.match(view,/disabled=\{marking\} onPress=\{\(\)=>void mark\(item\.id\)\}/);
});

test('Independent badges and scoped mark-all use one inbox per platform',()=>{
 for(const path of ['apps/android/app/NativeMemberHome.tsx','apps/pwa/src/app/VisualApp.tsx']){
  const ui=read(path);assert.match(ui,/scope="admin"/);assert.match(ui,/scope="activity"/);
  assert.match(ui,/memberNoticeSection\(activity\.inbox,'admin'\)/);assert.match(ui,/memberNoticeSection\(activity\.inbox,'activity'\)/);
 }
 for(const path of ['apps/android/features/notices/NativeNotices.tsx','apps/pwa/src/features/notices/MemberNotices.tsx']){
  const ui=read(path);assert.match(ui,/inbox\.sections&&/);assert.match(ui,/mark\(undefined,scope\)/);assert.doesNotMatch(ui,/mark\(\)/);
 }
 assert.ok(read('packages/shared/src/member-notifications.ts').includes("(!id&&scope?'/'+scope:'')"));
});

test('Push opens the actual module and explicit admin notices open the admin inbox',()=>{
 const exports={};const source=read('packages/shared/src/member-notifications.ts').replace(/import \{HAVANA_V2_DEV_API_BASE_URL as API\} from '\.\/api-base';/,"const API='https://example.invalid';");
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Date,Error});
 for(const [kind,screen] of Object.entries({'admin.announcement':'notices','chat.reaction':'chat','story.comment':'home','profile.photo':'home','book.updated':'family','calendar.event':'calendar','repertoire.updated':'repertoire','family.media':'family'}))assert.equal(exports.memberNoticeDestination(kind),screen);
 assert.equal(exports.memberNoticeDestination(null),'home');
 assert.match(read('apps/pwa/src/app/usePwaMemberNavigation.ts'),/navigateTo\(memberNoticeDestination\(event\.data\.kind\)\)/);
 assert.match(read('apps/android/features/notices/useNativePush.ts'),/return memberNoticeDestination\(kind\)/);
});

test('Read inbox clears only the corresponding OS alerts and profile edge back stays within profile',()=>{
 const delivery=read('cloudflare/src/modules/notices/push-delivery.js');
 assert.ok(delivery.includes('noticeId:message.id'));assert.ok(delivery.includes('tag:message.id'));
 const native=read('apps/android/features/notices/useNativeUnreadNotices.ts'),web=read('apps/pwa/src/features/notices/usePwaUnreadNotices.ts');
 assert.match(native,/confirmedReadNoticeIds/);assert.match(native,/dismissNotificationAsync/);assert.doesNotMatch(native,/dismissAllNotificationsAsync/);
 assert.match(web,/registration.getNotifications/);assert.match(web,/ids.has\(notice.tag\)/);
 const profile=read('apps/pwa/src/features/profile/MemberProfilePanel.tsx');assert.ok(profile.includes('if(activityContent)onBackActivity();else onClose();'));
});

test('Only confirmed IDs are removed, including Android system-rendered FCM tags',()=>{
 const exports={};const source=read('packages/shared/src/member-notifications.ts').replace(/import \{HAVANA_V2_DEV_API_BASE_URL as API\} from '\.\/api-base';/,"const API='https://example.invalid';");
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Date,Error});
 const first='123e4567-e89b-42d3-a456-426614174111',second='123e4567-e89b-42d3-a456-426614174222';
 const ids=exports.confirmedReadNoticeIds({items:[{id:first,readAt:10},{id:second,readAt:null}],unread:1});
 assert.equal(ids.has(first),true);assert.equal(ids.has(second),false);
 assert.equal(exports.presentedAndroidNoticeId('normal',{noticeId:first}),first);
 assert.equal(exports.presentedAndroidNoticeId('expo-notifications://foreign_notifications?tag='+first+'&id=0',{}),first);
 assert.equal(exports.presentedAndroidNoticeId('expo-notifications://foreign_notifications?tag=old&id=0',{}),null);
 assert.equal(exports.presentedAndroidNoticeId('unknown',{}),null);
});

// O0: actual service-worker message execution, not only source matching.
test('PWA closes exact confirmed OS notifications in worker context without touching unread alerts',async()=>{
 const first='123e4567-e89b-42d3-a456-426614174111',second='123e4567-e89b-42d3-a456-426614174222';
 const handlers={},closed=[];
 const notices=[{tag:first,data:{},close:()=>closed.push(first)},{tag:'webkit-tag',data:{noticeId:first},close:()=>closed.push('data')},{tag:second,data:{noticeId:second},close:()=>closed.push(second)}];
 const self={location:{origin:'https://example.test'},registration:{getNotifications:async(options)=>options?notices.filter(n=>n.tag===options.tag):notices},addEventListener:(name,fn)=>{handlers[name]=fn;}};
 runInNewContext(read('apps/pwa/public/sw.js'),{self,URL,Set});
 let pending;
 handlers.message({data:{type:'havana-close-read-notices',ids:[first,'invalid']},source:{url:'https://example.test/'},waitUntil:p=>{pending=p;}});
 await pending;assert.ok(closed.includes(first));assert.ok(closed.includes('data'));assert.ok(!closed.includes(second));
 const before=closed.length;
 handlers.message({data:{type:'havana-close-read-notices',ids:[second]},source:{url:'https://other.test/'},waitUntil:p=>{pending=p;}});
 assert.equal(closed.length,before);
});
test('O0 full-screen attachment preserves one private grant path and native media decoder',()=>{
 const phone=read('apps/android/features/notices/NativeNoticeAttachment.tsx'),web=read('apps/pwa/src/features/notices/NoticeAttachment.tsx');
 assert.match(phone,/<Modal visible=\{open\}/);assert.match(phone,/onRequestClose=\{close\}/);assert.match(phone,/setRatio\(w\/h\)/);
 assert.match(web,/showModal\(\)/);assert.match(web,/<dialog ref=\{dialog\}/);assert.match(web,/open&&/);
 for(const ui of [phone,web]){assert.match(ui,/getNoticeAttachment\(token,id,abort.signal\)/);assert.match(ui,/Cerrar visor/);}
 assert.match(phone,/<NativeMediaFilm url=\{url\}/);
 const css=read('apps/pwa/src/styles/home/home.css');assert.doesNotMatch(css,/hn-header-streak/);assert.match(css,/hn-header-bloom 5\.3s linear/);
});

test('Notice photo pool shares a grant before viewability, reuses it until expiry, bounds warmup and cancels when authorization disappears',async()=>{
 const exports={};
 const source=read('apps/android/features/notices/native-notice-inbox.ts').replace(/export \{createMemberNoticeInbox as createNativeNoticeInbox\} from '@havana\/shared';/,'');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 runInNewContext(code,{exports,Map,Set,Promise,Date,Error,AbortController});
 let now=1000;
 const calls=[],warm=[],signals=[];
 const pool=exports.createNoticePhotoPool(async(id,signal)=>{calls.push(id);signals.push(signal);return {url:'https://private/'+id,expiresAt:now+60000};},async url=>{warm.push(url);return true;},()=>now);
 const inbox={items:Array.from({length:6},(_,i)=>({id:'n'+i,kind:'admin.announcement',attachment:{kind:'photo'}})),unread:6};
 pool.warm(inbox);
 const first=pool.get('n0');assert.equal((await first).url,'https://private/n0');
 await Promise.all([pool.get('n1'),pool.get('n2')]);await Promise.resolve();
 assert.deepEqual(calls,['n0','n1','n2']);assert.equal(warm.length,3);
 assert.equal(pool.peek('n0').url,'https://private/n0');
 pool.warm(inbox);await pool.get('n0');assert.equal(calls.length,3);
 now+=50000;assert.equal(pool.peek('n0'),null);await pool.get('n0');assert.equal(calls.length,4);
 pool.warm(null);assert.equal(pool.peek('n0'),null);assert.ok(signals.every(signal=>signal.aborted));
 const phone=read('apps/android/features/notices/NativeNoticeAttachment.tsx');
 assert.match(phone,/photo\?photoPool.get\(id\):getNoticeAttachment\(token,id,abort.signal\)/);
 assert.match(phone,/cache:'force-cache'/);
 assert.match(phone,/photoPool.peek\(id\)/);
});

test('Profile activity reads on the row tap without navigating or touching administrator announcements',()=>{
 const web=read('apps/pwa/src/features/notices/MemberNotices.tsx'),native=read('apps/android/features/notices/NativeNotices.tsx');
 assert.match(web,/className="hn-activity-tap"/);
 assert.match(web,/event\.stopPropagation\(\);if\(!item\.readAt\)void mark\(item\.id\)/);
 assert.match(native,/const Card=admin\?View:Pressable/);
 assert.match(native,/onPress:\(\)=>\{if\(!item\.readAt\)void mark\(item\.id\);\}/);
 for(const ui of [web,native])assert.match(ui,/\{admin&&!item\.readAt&&</);
});
