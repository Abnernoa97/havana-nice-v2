import test from 'node:test';
import assert from 'node:assert/strict';
import {MemberCatalogCache} from '../packages/shared/src/member-catalog-cache.ts';
const event=(title)=>({id:'event',date:'11 diciembre 2026',title});
const songs=(title)=>[{id:'song',title,artist:'Artist',referenceUrl:''}];
function disk(){
 let value=null,owner;
 return {async read(token){return owner===token?structuredClone(value):null;},async write(token,next){owner=token;value=structuredClone(next);}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Cached dates paint before live data; same request replaces stale copy',async()=>{
 const store=disk(),first=new MemberCatalogCache(store);
 await first.loader('member-a','calendar')(async()=>[event('old')],()=>{},()=>true);await tick();
 const cold=new MemberCatalogCache(store);let resolve,painted=[];
 const running=cold.loader('member-a','calendar')(()=>new Promise(r=>{resolve=r;}),data=>painted=data,()=>true);
 await tick();assert.equal(painted[0].title,'old');
 resolve([event('new')]);assert.deepEqual(await running,{data:[event('new')],offline:false});
 await tick();const result=await cold.loader('member-a','calendar')(async()=>{throw new TypeError('Network request failed');},()=>{},()=>true);
 assert.equal(result.data[0].title,'new');assert.equal(result.offline,true);
});
test('Known invalidation prevents stale late responses and offline resurrection',async()=>{
 const store=disk(),cache=new MemberCatalogCache(store);await cache.loader('a','repertoire')(async()=>songs('old'),()=>{},()=>true);await tick();
 let resolve;const old=cache.loader('a','repertoire')(()=>new Promise(r=>{resolve=r;}),()=>{},()=>true);
 await tick();cache.invalidate('a');resolve(songs('late'));await assert.rejects(old,/Consulta cancelada/);await tick();
 await assert.rejects(cache.loader('a','repertoire')(async()=>{throw new TypeError('offline');},()=>assert.fail('stale'),()=>true));
});
test('Authorization errors do not fall back, and identity or age cannot expose data',async()=>{
 let now=1000;const store=disk(),cache=new MemberCatalogCache(store,()=>now);
 await cache.loader('a','event:one')(async()=>songs('private'),()=>{},()=>true);await tick();
 await assert.rejects(cache.loader('b','event:one')(async()=>{throw new TypeError('offline');},()=>assert.fail('other user'),()=>true));
 now+=49*3600000;
 await assert.rejects(cache.loader('a','event:one')(async()=>{throw new TypeError('offline');},()=>assert.fail('expired'),()=>true));
 now=1000;await assert.rejects(cache.loader('a','event:one')(async()=>{throw Error('401');},()=>{},()=>true),/401/);await tick();
 assert.equal(await store.read('a'),null);
});
test('Storage failure does not block network, empty server response replaces cache',async()=>{
 const broken=new MemberCatalogCache({read:async()=>{throw Error('disk');},write:async()=>{throw Error('disk');}});
 assert.deepEqual(await broken.loader('a','calendar')(async()=>[event('live')],()=>{},()=>true),{data:[event('live')],offline:false});
 const store=disk(),cache=new MemberCatalogCache(store);
 await cache.loader('a','calendar')(async()=>[event('old')],()=>{},()=>true);await tick();
 await cache.loader('a','calendar')(async()=>[],()=>{},()=>true);await tick();
 assert.deepEqual(await cache.loader('a','calendar')(async()=>{throw new TypeError('offline');},()=>{},()=>true),{data:[],offline:true});
});

test('Confirmed data persists even if its screen closes before disk work completes',async()=>{
 let release;const backing=disk();let first=true;
 const cache=new MemberCatalogCache({read:async token=>{if(first){first=false;await new Promise(r=>{release=r;});}return backing.read(token);},write:backing.write});
 let active=true;
 await cache.loader('a','calendar')(async()=>[event('fresh')],()=>{},()=>active);
 active=false;release();await tick();
 const next=new MemberCatalogCache(backing);
 const result=await next.loader('a','calendar')(async()=>{throw new TypeError('offline');},()=>{},()=>true);
 assert.equal(result.data[0].title,'fresh');
});
test('Newer same-key response wins; a parse TypeError does not reuse old data',async()=>{
 const backing=disk(),cache=new MemberCatalogCache(backing);
 let resolve;
 const old=cache.loader('a','calendar')(()=>new Promise(r=>{resolve=r;}),()=>{},()=>true);
 await cache.loader('a','calendar')(async()=>[event('new')],()=>{},()=>true);
 resolve([event('late')]);await assert.rejects(old,/Consulta cancelada/);await tick();
 const result=await cache.loader('a','calendar')(async()=>{throw new TypeError('offline');},()=>{},()=>true);
 assert.equal(result.data[0].title,'new');
 await assert.rejects(cache.loader('a','calendar')(async()=>{throw new TypeError('Malformed JSON object');},()=>{},()=>true),/Malformed/);
});

 test('Media catalogs reuse the member disk without persisting expiring capabilities or Admin originals',async()=>{
 const backing=disk(),cache=new MemberCatalogCache(backing),version='a'.repeat(64);
 const track={id:'track',title:'Song',artist:'Artist',album:'Album',position:1,sizeBytes:256,hasCover:true,audioUrl:'https://private/audio/grant',coverUrl:'https://private/cover/grant',coverVersion:version,mimeType:'audio/mpeg',token:'secret'};
 const page={id:'page',url:'https://private/book/grant',originalUrl:'https://private/original/grant',fit:'cover',position:0,published:true,mediaVersion:version,readerSizeBytes:512,readerMimeType:'image/webp'};
 assert.deepEqual((await cache.loader('a','audio')(async()=>[track],()=>{},()=>true)).data,[track]);
 await cache.loader('a','book')(async()=>[page],()=>{},()=>true);await tick();
 const stored=JSON.stringify(await backing.read('a'));
 assert.doesNotMatch(stored,/https:\/\/private|secret|originalUrl/);
 const cold=new MemberCatalogCache(backing),offline=async()=>{throw new TypeError('offline');};
 const audio=await cold.loader('a','audio')(offline,()=>{},()=>true);
 assert.equal(audio.offline,true);assert.equal(audio.data[0].audioUrl,'');assert.equal(audio.data[0].coverUrl,null);assert.equal(audio.data[0].mimeType,'audio/mpeg');
 const book=await cold.loader('a','book')(offline,()=>{},()=>true);
 assert.equal(book.data[0].url,'');assert.equal(book.data[0].mediaVersion,version);
 await assert.rejects(cold.loader('b','book')(offline,()=>assert.fail('cross-session'),()=>true));
 });

test('ABC Family directory stores only member metadata and stable cover identity; no grants or Admin storage',async()=>{
 const backing=disk(),cache=new MemberCatalogCache(backing),offline=async()=>{throw new TypeError('offline');};
 const directory={section:'Familia HAVANA NICE',mediaReady:true,storage:{private:42},albums:[{actorId:'member:fer',name:'Fer',photoCount:4,videoCount:1,mediaReady:true,coverUrl:'https://private/family/grant',coverVersion:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',coverSizeBytes:1024,coverMimeType:'image/jpeg'}]};
 await cache.loader('a','family:directory')(async()=>[directory],()=>{},()=>true);await tick();
 const stored=JSON.stringify(await backing.read('a'));assert.doesNotMatch(stored,/https:|storage|private/);
 const cold=new MemberCatalogCache(backing);
 const result=await cold.loader('a','family:directory')(offline,()=>{},()=>true);
 assert.equal(result.offline,true);assert.equal(result.data[0].albums[0].photoCount,4);assert.equal(result.data[0].albums[0].coverUrl,null);
 await assert.rejects(cold.loader('b','family:directory')(offline,()=>assert.fail(),()=>true));
 await assert.rejects(cold.loader('a','family:directory')(async()=>{throw Error('403');},()=>{},()=>true),/403/);
 await tick();assert.equal(await backing.read('a'),null);
});


test('same-session catalog RAM avoids redundant decrypt/read, but still checks live authority',async()=>{
 let reads=0,writes=0,requests=0,now=10000;
 const backing=disk(),store={read:async token=>{reads++;return backing.read(token);},write:async(token,value)=>{writes++;return backing.write(token,value);}};
 const cache=new MemberCatalogCache(store,()=>now);
 const fetch=async()=>{requests++;return [event('authorized')];};
 await cache.loader('a','calendar')(fetch,()=>{},()=>true);await tick();
 assert.equal(reads,1);assert.equal(writes,1);
 await cache.loader('a','calendar')(fetch,()=>{},()=>true);await tick();
 assert.equal(reads,1);assert.equal(requests,2);
 cache.invalidate('a');await tick();
 await cache.loader('a','calendar')(fetch,()=>{},()=>true);await tick();
 assert.equal(reads,2);
 await assert.rejects(cache.loader('b','calendar')(async()=>{throw new TypeError('offline');},()=>assert.fail('private cache leaked'),()=>true));
 assert.equal(reads,3);
});
