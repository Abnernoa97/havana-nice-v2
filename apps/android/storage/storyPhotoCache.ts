// A separate cache for the viewer's EXISTING look-ahead downloads.
// No changes to story upload, visible first-frame request, Chat or video.
import {File,Paths} from 'expo-file-system';
import {HAVANA_V2_DEV_API_BASE_URL as API,NATIVE_CACHE_POLICY,NATIVE_CACHE_FREE_RESERVE,type MemberStory} from '@havana/shared';
const PREFIX='hn-v2-retained-story-v1-';
const {budget:MAX_BYTES,items:MAX_ITEMS,max:MAX_JPEG}=NATIVE_CACHE_POLICY.story;
const FREE_RESERVE=NATIVE_CACHE_FREE_RESERVE;
const jobs=new Map<string,Promise<boolean>>();
let sweepAt=0,stamp=0;
function target(story:MemberStory,actorId:string):File|null{
 if(!/^member:[a-z0-9_-]{1,64}$/i.test(actorId)||!/^[a-f0-9-]{36}$/i.test(story.id)||
    !Number.isSafeInteger(story.createdAt)||!Number.isSafeInteger(story.expiresAt)||
    story.expiresAt<=Date.now()||story.expiresAt<=story.createdAt)return null;
 return new File(Paths.document,PREFIX+story.expiresAt+'-'+actorId.replace(':','_')+'--'+story.id+'-'+story.createdAt+'.jpg');
}
export function retainedStoryPhoto(story:MemberStory,actorId:string):string|null{
 try{const file=target(story,actorId);return file?.exists&&file.size>=4&&file.size<=MAX_JPEG?file.uri:null;}catch{return null;}
}
export function discardRetainedStoryPhoto(story:MemberStory,actorId:string){
 try{const file=target(story,actorId);if(file?.exists)file.delete();}catch{}
}
function room(){
 if(Paths.availableDiskSpace<FREE_RESERVE+MAX_JPEG)return false;
 const now=Date.now(),entries=Paths.document.list().filter((entry):entry is File=>entry instanceof File&&entry.name.startsWith(PREFIX));
 let size=0,count=0;
 for(const f of entries){
  const expiry=Number(f.name.slice(PREFIX.length).split('-')[0]);
  if(now-sweepAt>60_000&&Number.isFinite(expiry)&&expiry<=now){try{f.delete();continue;}catch{}}
  size+=f.size||0;count++;
 }
 sweepAt=now;
 return count+jobs.size<MAX_ITEMS&&size+(jobs.size+1)*MAX_JPEG<=MAX_BYTES;
}
export async function warmRetainedStoryPhoto(story:MemberStory,actorId:string):Promise<boolean>{
 if(retainedStoryPhoto(story,actorId))return true;
 let file:File|null;
 try{
  file=target(story,actorId);
  const url=new URL(story.photoUrl),base=new URL(API);
  if(!file||url.protocol!=='https:'||url.origin!==base.origin||url.search||url.hash||!/^\/api\/stories\/photo\/[a-f0-9]{32}$/.test(url.pathname))return false;
 }catch{return false;}
 const key=file.uri,existing=jobs.get(key);if(existing)return existing;
 const work=(async()=>{
  let part:File|undefined;
  try{
   if(!room())return false;
   part=new File(Paths.cache,'hn-v2-story-prefetch-'+Date.now()+'-'+(++stamp)+'.part');
   const result=await File.downloadFileAsync(story.photoUrl,part,{idempotent:true});
   if(!result.exists||result.size<4||result.size>MAX_JPEG||story.expiresAt<=Date.now())return false;
   const bytes=await result.bytes();
   if(bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)return false;
   if(file!.exists)return retainedStoryPhoto(story,actorId)!==null;
   await result.move(file!);
   return retainedStoryPhoto(story,actorId)!==null;
  }catch{return false;}
  finally{try{if(part?.exists&&part.name.startsWith('hn-v2-story-prefetch-'))part.delete();}catch{}}
 })();
 jobs.set(key,work);
 try{return await work;}finally{if(jobs.get(key)===work)jobs.delete(key);}
}
