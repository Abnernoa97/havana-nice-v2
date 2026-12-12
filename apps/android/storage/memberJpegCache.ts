// Optional native disk path for small, versioned JPEGs from an authorized list.
import {File,Paths} from 'expo-file-system';
import {HAVANA_V2_DEV_API_BASE_URL as API,NATIVE_CACHE_POLICY,NATIVE_CACHE_FREE_RESERVE,hasJpegBoundaryMarkers,hasExactCacheFile} from '@havana/shared';
const PREFIX='hn-v2-member-jpeg-v1-';
const {max:MAX_ITEM,budget:MAX_DISK,items:MAX_FILES,age:MAX_AGE}=NATIVE_CACHE_POLICY.memberJpeg;
const MIN_FREE=NATIVE_CACHE_FREE_RESERVE;
const jobs=new Map<string,Promise<string|null>>();
let serial=0;
export type RetainedJpeg={owner:string;kind:'profile'|'cover';version:string|null|undefined;size:number|null|undefined;url:string};
function fileFor(p:RetainedJpeg,localOnly=false):File|null{
 if(!/^member:[a-z0-9_-]{1,64}$/i.test(p.owner)||!p.version||
    !(p.kind==='profile'?/^[a-f0-9]{64}$/:/^[a-f0-9-]{36}$/i).test(p.version)||
    typeof p.size!=='number'||!Number.isSafeInteger(p.size)||p.size<4||p.size>MAX_ITEM)return null;
 if(localOnly&&p.url===''&&p.kind==='cover')return new File(Paths.document,PREFIX+p.owner.replace(':','_')+'--'+p.kind+'-'+p.version+'-'+p.size+'.jpg');
 const remote=new URL(p.url),base=new URL(API);
 const path=p.kind==='profile'?/^\/api\/profile\/photo\/[a-f0-9]{32}$/:/^\/api\/family\/media\/[a-f0-9]{32}$/;
 if(remote.protocol!=='https:'||remote.origin!==base.origin||remote.search||remote.hash||!path.test(remote.pathname))return null;
 return new File(Paths.document,PREFIX+p.owner.replace(':','_')+'--'+p.kind+'-'+p.version+'-'+p.size+'.jpg');
}
export function retainedJpeg(p:RetainedJpeg):string|null{
 try{const f=fileFor(p,true);return hasExactCacheFile(f,p.size)&&f.modificationTime!==null&&Date.now()-f.modificationTime<=MAX_AGE?f.uri:null;}catch{return null;}
}
export function discardRetainedJpeg(p:RetainedJpeg){
 try{const f=fileFor(p);if(f?.exists)f.delete();}catch{}
}
export function canRetainJpeg(p:RetainedJpeg):boolean{try{return !!fileFor(p);}catch{return false;}}
function room(bytes:number){
 if(Paths.availableDiskSpace<MIN_FREE+bytes)return false;
 let total=0,count=0;
 for(const f of Paths.document.list()){
  if(!(f instanceof File)||!f.name.startsWith(PREFIX))continue;
  if(f.modificationTime!==null&&Date.now()-f.modificationTime>MAX_AGE){try{f.delete();continue;}catch{}}
  total+=f.size||0;count++;
 }
 return count+jobs.size<MAX_FILES&&total+(jobs.size+1)*MAX_ITEM<=MAX_DISK;
}
export async function fetchRetainedJpeg(p:RetainedJpeg):Promise<string|null>{
 if(!p.url)return null;
 const cached=retainedJpeg(p);if(cached)return cached;
 let dest:File|null;
 try{dest=fileFor(p);if(!dest)return null;}catch{return null;}
 const key=dest.uri,existing=jobs.get(key);if(existing)return existing;
 // No queue, no mass prefetch: when both optional lanes are busy the ordinary Image owns this request.
 if(jobs.size>=2)return null;
 const work=(async()=>{
  let part:File|undefined;
  try{
   if(!room(p.size!))return null;
   if(dest!.exists)dest!.delete();
   part=new File(Paths.cache,'hn-v2-member-jpeg-transfer-'+Date.now()+'-'+(++serial)+'.part');
   const result=await File.downloadFileAsync(p.url,part,{idempotent:true});
   if(!hasExactCacheFile(result,p.size))return null;
   const bytes=await result.bytes();
   if(!hasJpegBoundaryMarkers(bytes))return null;
   await result.move(dest!);
   return retainedJpeg(p);
  }catch{return null;}
  finally{try{if(part?.exists&&part.name.startsWith('hn-v2-member-jpeg-transfer-'))part.delete();}catch{}}
 })();
 jobs.set(key,work);
 try{return await work;}finally{if(jobs.get(key)===work)jobs.delete(key);}
}
