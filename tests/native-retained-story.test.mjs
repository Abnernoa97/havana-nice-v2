import * as cachePolicy from '../packages/shared/src/cache-policy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const code=ts.transpileModule(read('apps/android/storage/storyPhotoCache.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const story=(id='a')=>({id:id.repeat(36),actorId:'member:other',name:'Other',createdAt:Date.now()-1000,expiresAt:Date.now()+60000,photoUrl:'https://worker.example/api/stories/photo/'+'b'.repeat(32)});
function setup({bytes=[255,216,1,255,217],free=1024**3}={}){
 const files=new Map();let calls=0;
 class File{
  constructor(dir,name){this.uri=name===undefined?dir:dir.uri+'/'+name;}
  get name(){return this.uri.split('/').at(-1);}
  get exists(){return files.has(this.uri);}
  get size(){return files.get(this.uri)?.length||0;}
  async bytes(){return files.get(this.uri);}
  delete(){files.delete(this.uri);}
  move(to){files.set(to.uri,files.get(this.uri));files.delete(this.uri);this.uri=to.uri;}
  static async downloadFileAsync(_url,to){calls++;files.set(to.uri,Uint8Array.from(bytes));return to;}
 }
 const dir=uri=>({uri,list:()=>[...files.keys()].filter(k=>k.startsWith(uri+'/')).map(k=>new File(k))});
 const exports={};
 runInNewContext(code,{exports,URL,Date,Math,Number,Map,Promise,Error,require:n=>n==='expo-file-system'?{File,Paths:{document:dir('file:///document'),cache:dir('file:///cache'),availableDiskSpace:free}}:{...cachePolicy,HAVANA_V2_DEV_API_BASE_URL:'https://worker.example'}});
 return {api:exports,files,calls:()=>calls};
}
test('look-ahead stores verified JPEG once, scopes by member and respects expiry',async()=>{
 const {api,files,calls}=setup(),s=story();
 assert.equal(api.retainedStoryPhoto(s,'member:one'),null);
 assert.deepEqual(await Promise.all([api.warmRetainedStoryPhoto(s,'member:one'),api.warmRetainedStoryPhoto(s,'member:one')]),[true,true]);
 assert.equal(calls(),1);assert.ok(api.retainedStoryPhoto(s,'member:one').startsWith('file:///document/'));
 assert.equal(api.retainedStoryPhoto(s,'member:two'),null);
 assert.equal(api.retainedStoryPhoto({...s,expiresAt:Date.now()-1},'member:one'),null);
 assert.equal(files.size,1);
});
test('invalid JPEG, unauthorized URL or low storage cannot be admitted',async()=>{
 for(const opts of [{bytes:[1,2,3,4]},{bytes:[255,216,1,255,0]},{bytes:[0,216,1,255,217]},{free:1024}]){
  const {api,files}=setup(opts);
  assert.equal(await api.warmRetainedStoryPhoto(story(),'member:one'),false);assert.equal(files.size,0);
 }
 const {api,calls}=setup();
 assert.equal(await api.warmRetainedStoryPhoto({...story(),photoUrl:'https://evil.example/photo'},'member:one'),false);
 assert.equal(calls(),0);
});
test('visible story is direct if absent, and warm lane cannot replace displayed photo or modify upload',()=>{
 const v=read('apps/android/features/stories/NativeStoryViewer.tsx'),p=read('apps/android/features/stories/NativeStoryPhoto.tsx');
 assert.match(v,/const photoUri=local&&badLocal!==local\?local:current\?\.photoUrl/);
 assert.match(v,/readyStoryId!==current\.id/);
 assert.match(v,/stories\.slice\(position\+1,position\+3\)/);
 assert.match(v,/if\(alive&&!kept.*Image\.prefetch/);
 assert.match(v,/discardRetainedStoryPhoto\(current,actorId\)/);
 assert.match(p,/fadeDuration=\{0\}/);
 assert.match(read('apps/android/features/stories/useNativeStories.ts'),/quality:0\.82/);
});
