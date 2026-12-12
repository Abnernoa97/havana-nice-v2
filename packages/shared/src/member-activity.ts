import {HAVANA_V2_DEV_API_BASE_URL as API} from './api-base';
import type {MemberScreen} from './memberModules';
export type MemberActivityType='module.open'|'audio.play';
type Platform='android'|'iphone';
export type ActivityEvent={id:string;type:MemberActivityType;target:string;at:number};
export type ActivityDisk={read:(token:string)=>Promise<unknown>;write:(token:string,events:ActivityEvent[])=>Promise<void>};
const MAX_AGE=48*60*60*1000,MAX_PENDING=256,BATCH=16;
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
 (e.type==='module.open'||e.type==='audio.play')&&typeof e.target==='string'&&e.target.length>0&&e.target.length<=100&&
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
 target:MemberScreen|string,source:Platform):Promise<boolean>{
 if(!token||!target||target.length>100)return false;
 // The isolated native BOOK WebView has no persistent storage. Keep the
 // previous direct endpoint there; normal Android/iPhone roots use the queue.
 if(!disk){
  try{const res=await fetch(API+'/api/member/activity',{method:'POST',cache:'no-store',
   headers:{Authorization:'Bearer '+token,'content-type':'application/json','x-havana-platform':source},
   body:JSON.stringify({type,target})});return res.ok;}catch{return false;}
 }
 if(!owner||revoked||owner!==token||platform!==source)return false;
 const generation=epoch;await ready;
 if(owner!==token||epoch!==generation||revoked)return false;
 const at=Date.now(),key=type+':'+target,prior=recently.get(key);
 if(prior!==undefined&&at-prior<5000)return true;
 if(recently.size>=256)recently.clear();
 recently.set(key,at);
 const id=at.toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
 entries=[...entries,{id,type,target,at}].slice(-MAX_PENDING);
 await save(token,generation);schedule(650);return true;
}
