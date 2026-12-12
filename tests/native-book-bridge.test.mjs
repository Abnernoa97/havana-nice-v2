import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {BOOK_ORIGIN,BOOK_READER_URL,bookContextDeliveryScript,trustedBookUrl} from '../apps/android/features/book/book-bridge.ts';
import {parseNativeBookContext} from '../apps/pwa/src/app/native-book-context.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const token='A'.repeat(64);
const event='781c1e49-216e-475b-8245-a4efb1b7250b';

test('Android opens the PWA 3D directly in its own shell with the existing login',()=>{
 const n=read('apps/android/features/book/NativeBook.tsx');
 assert.match(n,/<WebView<object>/);
 assert.match(n,/onMessage=\{event=>onReaderStatus\(event.nativeEvent.data\)\}/);
 assert.match(n,/onLoadEnd=/);
 assert.match(n,/phaseRef.current==='script-started'/);
 assert.doesNotMatch(n,/if\(trustedBookUrl\(event.nativeEvent.url\)\)/);
 assert.match(n,/Do NOT mask the embedded page/);
 assert.doesNotMatch(n,/loading:\{position:'absolute',top:90,bottom:0/);
 assert.match(n,/readerWatchdog/);
 assert.match(n,/ActivityIndicator/);
 assert.match(n,/message.type!=='havana-v2-book-status'/);
 assert.doesNotMatch(n,/injectedJavaScriptObject=/);
 assert.match(n,/bookContextDeliveryScript\(nativeContext\)/);
 assert.match(n,/\.injectJavaScript\(bookContextDeliveryScript/);
 assert.match(n,/source=\{\{uri:READER\}\}/);
 assert.match(n,/const READER=BOOK_READER_URL;/);
 assert.equal(BOOK_READER_URL,BOOK_ORIGIN+'/book');
 assert.equal(trustedBookUrl(BOOK_READER_URL),true);
 assert.equal(trustedBookUrl(BOOK_ORIGIN+'/book.html'),false);
 assert.equal(trustedBookUrl('https://untrusted.example/book'),false);
 assert.match(n,/location\.pathname==="\/book"/);
 assert.match(n,/token,eventId:calendarEventId\|\|''/);
 assert.match(n,/onShouldStartLoadWithRequest=\{event=>trustedBookUrl\(event.url\)\}/);
 assert.match(n,/domStorageEnabled=\{false\}/);
 assert.match(n,/thirdPartyCookiesEnabled=\{false\}/);
 assert.match(n,/setSupportMultipleWindows=\{false\}/);
 assert.match(n,/window.dispatchEvent\(new Event\("havana-v2-book-refresh"\)\)/);
 assert.doesNotMatch(n,/Linking\.|Alert\.alert|pwaReaderUrl|FlatList|getBookPages|havana-v2-book-auth|AUTHORIZED|injectedJavaScriptBeforeContentLoaded/);
 assert.doesNotMatch(n,/\?token=|localStorage|AsyncStorage|startNamedChatSession|restoreNamedChatSession/);
});
test('The embedded PWA uses PageFlip and a single native-boot session delivery, without browser login',()=>{
 const p=read('apps/pwa/src/app/native-book-main.tsx');
 const h=read('apps/pwa/book.html');
 const reader=read('apps/pwa/src/features/book/BookReader.tsx');
 assert.doesNotMatch(p,/\.injectedObjectJson\?\.\(|attempts>=30/);
 assert.match(p,/window.addEventListener\('havana-v2-book-context',onContext\)/);
 assert.match(p,/reportReaderPhase\('boot'\)/);
 assert.match(p,/parseNativeBookContext\(/);
 assert.match(p,/const MemberBook=lazy/);
 assert.match(p,/parseNativeBookContext\(typeof detail==='string'\?detail:null\)/);
 assert.match(p,/\.hn-book-empty:not\(\[role\]\)/);
 assert.match(p,/reportReaderStatus\(state\)/);
 assert.match(p,/reportReaderPhase\('boot'\)/);
 assert.match(p,/reportReaderPhase\('session'\)/);
 assert.match(p,/sendPhase\('pages'\)/);
 assert.doesNotMatch(p,/JSON\.stringify\(\{[^}]*token[^}]*\}\)/);
 assert.match(p,/stf__block/);
 assert.match(h,/id="book-boot-status"/);
 assert.match(p,/JSON\.stringify\(\{type:'havana-v2-book-status',status\}\)/);
 assert.match(p,/const CalendarMemories=lazy/);
 assert.match(p,/<CalendarMemories token=\{context.token\}/);
 assert.match(reader,/new PageFlip\(/);
 assert.match(h,/Content-Security-Policy/);
 assert.match(h,/frame-src 'none'/);
 assert.match(h,/script-src 'self'/);
 assert.doesNotMatch(p,/startNamedChatSession|restoreNamedChatSession|window\.location\.search|localStorage|new WebSocket/);
});
test('Android session delivery only targets the trusted BOOK origin and returns event metadata',()=>{
 const payload={token,eventId:event,title:'Recuerdo "A" <B>'};
 const delivered=[];
 const js=bookContextDeliveryScript(payload);
 class NativeEvent{constructor(type,options){this.type=type;this.detail=options.detail;}}
 const window={dispatchEvent:e=>delivered.push(e)};
 const normal={window,location:{origin:BOOK_ORIGIN,pathname:'/book',search:'',hash:''},CustomEvent:NativeEvent};
 runInNewContext(js,normal);
 assert.equal(delivered.length,1);
 assert.deepEqual(JSON.parse(delivered[0].detail),payload);
 assert.ok(!js.includes('localStorage')&&!js.includes('document.cookie'));
 for(const wrong of [{origin:'https://untrusted.example',pathname:'/book'},
  {origin:BOOK_ORIGIN,pathname:'/admin'},
  {origin:BOOK_ORIGIN,pathname:'/book',search:'?token=bad'}]){
  delivered.length=0;
  runInNewContext(js,{window,CustomEvent:NativeEvent,location:{
   origin:wrong.origin,pathname:wrong.pathname,search:wrong.search||'',hash:''}});
  assert.equal(delivered.length,0);
 }
});
test('One-time native object strictly validates the event and token without persistence',()=>{
 assert.deepEqual(parseNativeBookContext(JSON.stringify({token,eventId:'',title:''})),
  {token,memory:null});
 assert.deepEqual(parseNativeBookContext(JSON.stringify({token,eventId:event.toUpperCase(),title:'Recuerdo'})),
  {token,memory:{eventId:event,title:'Recuerdo'}});
 assert.equal(parseNativeBookContext(null),null);
 assert.equal(parseNativeBookContext('not-json'),null);
 assert.equal(parseNativeBookContext(JSON.stringify({token:'invalid'})),null);
 assert.equal(parseNativeBookContext(JSON.stringify({token,eventId:'../../etc/passwd'})),null);
 assert.equal(parseNativeBookContext(JSON.stringify({token,eventId:'a'.repeat(700)})),null);
});

test('Embedded Calendar memory provides viewport height for complete next/previous BOOK controls',()=>{
 const src=read('apps/android/features/book/NativeBook.tsx');
 const reader=read('apps/pwa/src/features/book/BookReader.tsx');
 assert.match(src,/useWindowDimensions/);
 assert.match(src,/embeddedHeight=Math\.min\(740,Math\.max\(620/);
 assert.match(src,/embedded&&\{height:embeddedHeight\}/);
 assert.doesNotMatch(src,/inlineRoot:\{height:490/);
 assert.match(reader,/className="hn-book-controls"/);
 assert.match(reader,/aria-label="Página anterior"/);
 assert.match(reader,/aria-label="Página siguiente"/);
 assert.match(reader,/new PageFlip\(/);
});

test('BOOK decoded leaves retain their exact representation through grant renewal',async()=>{
 const {syncBookImage}=await import('../apps/pwa/src/features/book/book-image-version.ts');
 let error;
 const image={src:'https://worker.example/old',complete:true,naturalWidth:1200,dataset:{bookVersion:'a'.repeat(64)},addEventListener:(type,fn)=>{if(type==='error')error=fn;}};
 syncBookImage(image,'https://worker.example/new','a'.repeat(64));
 assert.equal(image.src,'https://worker.example/old');
 error();assert.equal(image.src,'https://worker.example/new');
 syncBookImage(image,'https://worker.example/changed','b'.repeat(64));
 assert.equal(image.src,'https://worker.example/changed');
 assert.equal(image.dataset.bookVersion,'b'.repeat(64));
 image.complete=false;
 syncBookImage(image,'https://worker.example/cold','b'.repeat(64));
 assert.equal(image.src,'https://worker.example/cold');
 syncBookImage(image,'https://worker.example/legacy');
 assert.equal(image.src,'https://worker.example/legacy');
 assert.equal(image.dataset.bookVersion,undefined);
});

test('Only authorized member BOOK retains already-viewed exact pages without modifying PageFlip or its direct source',()=>{
 const reader=read('apps/pwa/src/features/book/BookReader.tsx');
 const cache=read('apps/pwa/src/features/book/useRetainedBookPage.ts');
 assert.match(reader,/useRetainedBookPage\(memberToken,edition==='book'&&mode==='flip'&&!turning&&!failure\?pages\[page\]/);
 assert.match(read('apps/pwa/src/features/book/MemberBook.tsx'),/memberToken=\{token\}/);
 assert.match(cache,/if\(img\.complete&&img\.naturalWidth>0\)continue/);
 assert.match(cache,/urls\.current\.size<4/);
 assert.match(cache,/img\.src===url&&img\.dataset\.bookVersion===version/);
 assert.match(cache,/retainPrivateMedia\(token,media,controller\.signal\)/);
 assert.match(cache,/controller\.abort\(\)/);
 assert.doesNotMatch(cache,/new PageFlip|updateFromHtml|canvas/);
 assert.match(reader,/new PageFlip\(/);
 assert.match(reader,/bookMediaUrl\(item\.url\)/);
});

 test('Member BOOK offline catalog uses grant-free identities and keeps the same PageFlip engine',()=>{
 const member=read('apps/pwa/src/features/book/MemberBook.tsx'),reader=read('apps/pwa/src/features/book/BookReader.tsx'),cache=read('apps/pwa/src/features/book/useRetainedBookPage.ts');
 assert.match(member,/pwaCatalogCache\.loader<BookPage\[\]>\(token,'book'\)/);
 assert.match(member,/if\(!navigator\.onLine\)throw new TypeError\('offline'\)/);
 assert.match(member,/setOffline\(result\.offline\)/);
 assert.match(reader,/src=\{cover\|\|undefined\}/);
 assert.match(cache,/readRetainedMediaByIdentity\(token,identity,controller\.signal\)/);
 assert.match(cache,/URL\.revokeObjectURL\(oldUrl\)/);
 assert.match(reader,/new PageFlip\(/);
 });

test('Android book isolates its page gesture without changing the shared 3D renderer',()=>{
 const native=read('apps/android/features/book/NativeBook.tsx'),css=read('apps/pwa/src/app/native-book-reader.css'),reader=read('apps/pwa/src/features/book/BookReader.tsx');
 assert.match(native,/nestedScrollEnabled=\{!familyInline\} overScrollMode="never"/);
 assert.match(css,/\.hn-native-book-shell \.hn-book-stage/);
 assert.match(css,/touch-action:pan-y;overscroll-behavior-x:contain;overscroll-behavior-y:auto/);
 assert.match(reader,/closest\('\.hn-native-book-shell'\)/);
 assert.match(reader,/setPointerCapture\(event\.pointerId\)/);
});
