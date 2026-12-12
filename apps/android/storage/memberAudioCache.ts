// Optional, cancellable retention of an already listened-to track.
// The playlist remains the only player. Never persist expiring capability URLs.
import {File,Paths} from 'expo-file-system';
import {privateAudioUrl,NATIVE_CACHE_POLICY,NATIVE_CACHE_FREE_RESERVE,hasExactCacheFile,type AudioTrack} from '@havana/shared';
const PREFIX='hn-v2-audio-retained-v1-';
const {budget:MAX_BYTES,max:MAX_TRACK,items:MAX_FILES,age:MAX_AGE}=NATIVE_CACHE_POLICY.audio;
const MIN_FREE=NATIVE_CACHE_FREE_RESERVE;
const extensions:Record<string,string>={'audio/mpeg':'mp3','audio/mp4':'m4a','audio/x-m4a':'m4a','audio/aac':'aac','audio/wav':'wav','audio/wave':'wav'};
let active=false,stamp=0;
function destination(track:AudioTrack,owner:string):File|null{
 if(!/^member:[a-z0-9_-]{1,64}$/i.test(owner)||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(track.id)||
    !Number.isSafeInteger(track.sizeBytes)||track.sizeBytes<128||track.sizeBytes>MAX_TRACK||(track.audioUrl!==''&&!privateAudioUrl(track.audioUrl)))return null;
 const ext=extensions[track.mimeType||''];if(!ext)return null;
 return new File(Paths.document,PREFIX+owner.replace(':','_')+'--'+track.id+'-'+track.sizeBytes+'.'+ext);
}
export function retainedAudio(track:AudioTrack,owner:string):string|null{
 try{
  const file=destination(track,owner);
  return hasExactCacheFile(file,track.sizeBytes)?file.uri:null;
 }catch{return null;}
}
// Only at initial catalog load, before the player has opened a local source.
export function pruneOldRetainedAudio(){
 try{
  const now=Date.now();
  for(const file of Paths.document.list())if(file instanceof File&&file.name.startsWith(PREFIX)&&
    file.modificationTime!==null&&now-file.modificationTime>MAX_AGE)try{file.delete();}catch{}
 }catch{}
}
function hasRoom(bytes:number){
 if(Paths.availableDiskSpace<MIN_FREE+bytes)return false;
 const files=Paths.document.list().filter((f):f is File=>f instanceof File&&f.name.startsWith(PREFIX));
 return files.length<MAX_FILES&&files.reduce((sum,f)=>sum+(f.size||0),0)+bytes<=MAX_BYTES;
}
export async function retainListenedAudio(track:AudioTrack,owner:string,signal:AbortSignal):Promise<boolean>{
 if(active||signal.aborted||!privateAudioUrl(track.audioUrl))return false;
 if(retainedAudio(track,owner))return true;
 let dest:File|null;
 try{dest=destination(track,owner);if(!dest||!hasRoom(track.sizeBytes))return false;}catch{return false;}
 active=true;let part:File|undefined;
 try{
  const url=privateAudioUrl(track.audioUrl);if(!url||signal.aborted)return false;
  part=new File(Paths.cache,'hn-v2-audio-transfer-'+Date.now()+'-'+(++stamp)+'.part');
  const task=File.createDownloadTask(url,part,{signal});
  const complete=await task.downloadAsync();
  if(signal.aborted||!hasExactCacheFile(complete,track.sizeBytes))return false;
  if(dest.exists)return dest.size===track.sizeBytes;
  await complete.move(dest);
  return hasExactCacheFile(dest,track.sizeBytes);
 }catch{return false;}
 finally{
  try{if(part?.exists&&part.name.startsWith('hn-v2-audio-transfer-'))part.delete();}catch{}
  active=false;
 }
}
