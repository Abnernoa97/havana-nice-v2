import {HAVANA_V2_DEV_API_BASE_URL as API} from './api-base';
import type {MemberScreen} from './memberModules';
export type MemberActivityType='module.open'|'audio.play'|'audio.listen';
type Platform='android'|'iphone';
export type ActivityEvent={id:string;type:MemberActivityType;target:string;at:number;seconds?:number;playbackId?:string;startedAt?:number};
export type ActivityDisk={read:(token:string)=>Promise<unknown>;write:(token:string,events:ActivityEvent[])=>Promise<void>};
const MAX_AGE=48*60*60*1000,MAX_PENDING=256,BATCH=16;
const eventId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
type PlaybackObservation={seconds:number;playbackId:string;startedAt:number};
function validPlayback(e:Partial<PlaybackObservation>,at:number){
 return Number.isSafeInteger(e.seconds)&&Number(e.seconds)>=1&&Number(e.seconds)<=86400&&
 typeof e.playbackId==='string'&&/^[-a-z0-9]{20,80}$/i.test(e.playbackId)&&
 Number.isSafeInteger(e.startedAt)&&Number(e.startedAt)>=at-MAX_AGE&&Number(e.startedAt)<=at;
}
let disk:ActivityDisk|undefined,owner='',platform:Platform='iphone',epoch=0;
let entries:ActivityEvent[]=[],ready:Promise<void>=Promise.resolve(),writes:Promise<unknown>=Promise.resolve();
let timer:ReturnType<typeof setTimeout>|undefined,flight:Promise<void>|undefined,attempt=0;
let foreground=true,revoked=false;
const recently=new Map<string,number>();
export function configureMemberActivityStorage(value:ActivityDisk){disk=value;}
function valid(value:unknown):value is ActivityEvent{
 if(!value||typeof value!=='object')return false;
 const e=value as ActivityEvent;
 return typeof e.id==='string'&&/^[-a-z0-9]{20,80}$/i.test(e.id)&&
 (e.type==='module.open'||e.type==='audio.play'||(e.type==='audio.listen'&&validPlayback(e,e.at)))&&typeof e.target==='string'&&e.target.length>0&&e.target.length<=100&&
 Number.isSafeInteger(e.at)&&e.at>=Date.now()-MAX_AGE&&e.at<=Date.now()+60000;
}
function save(token:string,generation:number){
 const snapshot=entries.slice();
 const job=writes.catch(()=>{}).then(async()=>{if(owner===token&&epoch===generation)await disk?.write(token,snapshot);});
 writes=job;return job.catch(()=>{});
}
function schedule(delay:number){
 if(!owner||!foreground||revoked||timer!==undefined||!entries.length)return;
 timer=setTimeout(()=>{timer=undefined;void flushMemberActivity();},delay);
}
export function setMemberActivityForeground(active:boolean){
 foreground=active;
 if(!active){if(timer!==undefined)clearTimeout(timer);timer=undefined;return;}
 void flushMemberActivity();
}
export function setMemberActivitySession(token:string,source:Platform){
 if(owner===token&&platform===source)return;
 const previous=owner;epoch++;owner=token;platform=source;entries=[];recently.clear();attempt=0;revoked=false;
 if(timer!==undefined)clearTimeout(timer);timer=undefined;flight=undefined;
 const generation=epoch;
 // Explicit loss of authorization discards only the activity queue, never Chat.
 const wait=writes.catch(()=>{});
 if(!token&&previous&&disk)writes=wait.then(()=>disk?.write(previous,[])).catch(()=>{});
 ready=writes.catch(()=>{}).then(async()=>{
  if(!token||!disk)return;
  try{const stored=await disk.read(token);if(owner===token&&epoch===generation&&Array.isArray(stored)){
   const merged=new Map<string,ActivityEvent>();
   for(const item of [...stored,...entries])if(valid(item))merged.set(item.id,item);
   entries=[...merged.values()].slice(-MAX_PENDING);schedule(100);
  }}catch{/* An unavailable disk does not block the app. */}
 });
}
export function flushMemberActivity():Promise<void>{
 if(!owner||!foreground||revoked)return Promise.resolve();
 if(flight)return flight;
 const token=owner,generation=epoch,source=platform;
 if(timer!==undefined)clearTimeout(timer);timer=undefined;
 const current=()=>owner===token&&epoch===generation;
 const work=(async()=>{
  await ready;
  if(!current())return;
  const previousCount=entries.length;entries=entries.filter(valid);if(!entries.length){if(previousCount)await save(token,generation);return;}
  const batch=entries.slice(0,BATCH);
  await save(token,generation);if(!current()||!foreground||revoked)return;
  const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),12000);
  try{
   const response=await fetch(API+'/api/member/activity',{method:'POST',cache:'no-store',signal:ctl.signal,
    headers:{Authorization:'Bearer '+token,'content-type':'application/json','x-havana-platform':source},
    body:JSON.stringify({events:batch})});
   if(!current())return;
   if(response.status===401||response.status===403){revoked=true;entries=[];await save(token,generation);return;}
   if(!response.ok)throw Error('activity pending');
   const result=await response.json() as {accepted?:unknown;rejected?:unknown};
   if(!current())return;
   if(!Array.isArray(result.accepted)||!Array.isArray(result.rejected))throw Error('invalid activity acknowledgement');
   const allowed=new Set(batch.map(e=>e.id));
   const done=new Set([...result.accepted,...result.rejected].filter((id):id is string=>typeof id==='string'&&allowed.has(id)));
   if(!done.size)throw Error('no activity acknowledgement');
   entries=entries.filter(e=>!done.has(e.id));attempt=0;await save(token,generation);
  }catch{if(current())attempt=Math.min(attempt+1,6);}
  finally{clearTimeout(timeout);}
 })();
 flight=work;void work.finally(()=>{if(current()&&flight===work){flight=undefined;schedule(attempt?Math.min(60000,1000*2**attempt):200);}}).catch(()=>{});
 return work;
}
export async function logMemberActivity(token:string,type:MemberActivityType,
 target:MemberScreen|string,source:Platform,playback?:PlaybackObservation):Promise<boolean>{
 if(!token||!target||target.length>100)return false;
 if(type==='audio.listen'&&(!playback||!validPlayback(playback,Date.now())))return false;
 // The isolated native BOOK WebView has no persistent storage. Keep the
 // previous direct endpoint there; normal Android/iPhone roots use the queue.
 if(!disk){
  if(type==='audio.listen')return false; // observed intervals require the persistent queue
  try{const res=await fetch(API+'/api/member/activity',{method:'POST',cache:'no-store',
   headers:{Authorization:'Bearer '+token,'content-type':'application/json','x-havana-platform':source},
   body:JSON.stringify({type,target})});return res.ok;}catch{return false;}
 }
 if(!owner||revoked||owner!==token||platform!==source)return false;
 const generation=epoch;await ready;
 if(owner!==token||epoch!==generation||revoked)return false;
 const at=Date.now(),key=type+':'+target,prior=recently.get(key);
 if(type!=='audio.listen'){
  if(prior!==undefined&&at-prior<5000)return true;
  if(recently.size>=256)recently.clear();
  recently.set(key,at);
 }
 const id=eventId();
 entries=[...entries,{id,type,target,at,...(type==='audio.listen'&&playback?playback:{})}].slice(-MAX_PENDING);
 await save(token,generation);schedule(650);return true;
}

/** Observed playback progress only, no timer, no player control, no seek inflation.
 * Count conservative intervals while samples arrive. Long suspended gaps are unknown.
 */
export function createAudioActivityTracker(){
 let last:{token:string;track:string;playing:boolean;position:number;at:number}|null=null;
 let session:{id:string;startedAt:number;total:number;reported:number}|null=null;
 return {sample(token:string,track:string,playing:boolean,position:number,at:number,
  emit:(token:string,track:string,observation:PlaybackObservation)=>void){
   if(!Number.isFinite(position)||!Number.isFinite(at))return;
   const flush=()=>{
    if(!last||!session)return;
    const seconds=Math.min(86400,Math.floor(session.total));
    if(seconds>session.reported){emit(last.token,last.track,{seconds,playbackId:session.id,startedAt:session.startedAt});session.reported=seconds;}
   };
   if(last&&last.token!==token){last=null;session=null;}
   if(last&&session&&(last.track!==track||!playing)){flush();session=null;}
   if(token&&track&&playing&&!session)session={id:eventId(),startedAt:at,total:0,reported:0};
   if(last&&session&&last.track===track&&last.playing&&playing&&track){
    const wall=(at-last.at)/1000,advance=position-last.position;
    if(wall>0&&wall<=5&&advance>0&&advance<=wall*1.35+.35)session.total+=Math.min(wall,advance);
    if(Math.floor(session.total)-session.reported>=30)flush();
   }
   last=token&&track?{token,track,playing,position,at}:null;
  }};
}
