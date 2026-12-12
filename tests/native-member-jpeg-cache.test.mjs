import * as cachePolicy from '../packages/shared/src/cache-policy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(readFileSync(new URL('../apps/android/storage/memberJpegCache.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const photo={owner:'member:one',kind:'profile',version:'a'.repeat(64),size:5,url:'https://worker.example/api/profile/photo/'+'b'.repeat(32)};
function setup({free=1024**3,bytes=[255,216,3,255,217]}={}){
 const files=new Map();let requests=0;
 class File{
  constructor(dir,name){this.uri=name===undefined?dir:dir.uri+'/'+name;}
  get name(){return this.uri.split('/').at(-1);}
  get exists(){return files.has(this.uri);}
  get size(){return files.get(this.uri)?.length||0;}
  get modificationTime(){return Date.now();}
  async bytes(){return files.get(this.uri);}
  delete(){files.delete(this.uri);}
  move(dest){files.set(dest.uri,files.get(this.uri));files.delete(this.uri);this.uri=dest.uri;}
  static async downloadFileAsync(url,file){requests++;files.set(file.uri,Uint8Array.from(bytes));return file;}
 }
 const dir=uri=>({uri,list:()=>[...files.keys()].filter(x=>x.startsWith(uri+'/')).map(x=>new File(x))});
 const exports={};
 runInNewContext(code,{exports,URL,Date,Math,Number,Map,Promise,Error,require:name=>name==='expo-file-system'?{File,Paths:{cache:dir('file:///cache'),document:dir('file:///document'),availableDiskSpace:free}}:{...cachePolicy,HAVANA_V2_DEV_API_BASE_URL:'https://worker.example'}});
 return {api:exports,files,requests:()=>requests};
}
test('Same version survives renewed grant and simultaneous requests; different owner or version never hits',async()=>{
 const {api,requests}=setup();
 const [a,b]=await Promise.all([api.fetchRetainedJpeg(photo),api.fetchRetainedJpeg(photo)]);
 assert.ok(a.startsWith('file:///document/'));assert.equal(a,b);assert.equal(requests(),1);
 assert.equal(await api.fetchRetainedJpeg({...photo,url:'https://worker.example/api/profile/photo/'+'c'.repeat(32)}),a);
 assert.equal(requests(),1);
 assert.equal(api.retainedJpeg({...photo,version:'d'.repeat(64)}),null);
 assert.equal(api.retainedJpeg({...photo,owner:'member:two'}),null);
});
test('Malformed, incomplete, large or low-storage images fall back without writing a completed entry',async()=>{
 for(const opts of [{bytes:[1,2,3,4,5]},{bytes:[255,216,255,217]},{free:1}]){
  const {api,files}=setup(opts);assert.equal(await api.fetchRetainedJpeg(photo),null);assert.equal(files.size,0);
 }
 const {api,requests}=setup();
 for(const patch of [{url:'https://outside.example/photo'},{size:1_500_001},{version:null}])assert.equal(await api.fetchRetainedJpeg({...photo,...patch}),null);
 assert.equal(requests(),0);
});

test('O4.2 retained file verification rejects missing, short and oversized files without I/O',()=>{
 const {hasExactCacheFile,hasJpegBoundaryMarkers}=cachePolicy;
 for(const file of [null,undefined,{exists:false,size:5},{exists:true,size:4},{exists:true,size:6}])assert.equal(hasExactCacheFile(file,5),false);
 assert.equal(hasExactCacheFile({exists:true,size:5},5),true);
 for(const bytes of [[],[255],[255,216],[255,216,3,255],[0,216,3,255,217],[255,216,3,255,0]])assert.equal(hasJpegBoundaryMarkers(Uint8Array.from(bytes)),false);
 assert.equal(hasJpegBoundaryMarkers(Uint8Array.from([255,216,3,255,217])),true);
});

test('ABC offline cover uses only previously verified bytes for the exact member and version',async()=>{
 const {api,requests}=setup();
 const cover={owner:'member:one',kind:'cover',version:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',size:5,url:'https://worker.example/api/family/media/'+'b'.repeat(32)};
 assert.equal(api.retainedJpeg({...cover,url:''}),null);
 assert.equal(await api.fetchRetainedJpeg({...cover,url:''}),null);
 assert.equal(requests(),0);
 const path=await api.fetchRetainedJpeg(cover);assert.ok(path.startsWith('file:///document/'));
 assert.equal(api.retainedJpeg({...cover,url:''}),path);
 assert.equal(api.retainedJpeg({...cover,url:'',owner:'member:two'}),null);
 assert.equal(api.retainedJpeg({...cover,url:'',version:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'}),null);
 assert.equal(api.retainedJpeg({...photo,url:''}),null);
 assert.equal(await api.fetchRetainedJpeg({...cover,url:''}),null);
 assert.equal(requests(),1);
});
