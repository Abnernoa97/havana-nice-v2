import type {MemberNoticeInbox,MemberNoticeScope} from './member-notifications';

// One RAM-only inbox for the authenticated shell. UI and badge share it.
// No push registration, transport, disk storage or additional timers.
type Snapshot={inbox:MemberNoticeInbox|null;loading:boolean;error:string;marking:boolean};
type Read=(signal:AbortSignal)=>Promise<MemberNoticeInbox>;
type Mark=(id?:string,scope?:MemberNoticeScope)=>Promise<void>;
type Pending={controller:AbortController;promise:Promise<void>};

export function createMemberNoticeInbox(read:Read,write:Mark,isDenied:(error:unknown)=>boolean,now=()=>Date.now()){
 let snapshot:Snapshot={inbox:null,loading:true,error:'',marking:false};
 let active=false,dirty=true,lastSuccess=0;
 let pending:Pending|null=null;
 const listeners=new Set<()=>void>();
 const publish=(patch:Partial<Snapshot>)=>{
  snapshot={...snapshot,...patch};
  for(const listener of listeners)listener();
 };
 const subscribe=(listener:()=>void)=>{
  listeners.add(listener);return()=>{listeners.delete(listener);};
 };
 const getSnapshot=()=>snapshot;
 const setActive=(next:boolean)=>{
  if(active===next)return;
  active=next;
  if(!active){
   dirty=true;
   const old=pending;pending=null;old?.controller.abort();
  }
 };
 const report=(error:unknown,fallback:string)=>{
  const denied=isDenied(error);
  if(denied){lastSuccess=0;dirty=true;}
  publish({...(denied?{inbox:null}:{}),loading:false,
   error:error instanceof Error?error.message:fallback});
 };
 const refresh=(force=false):Promise<void>=>{
  if(force)dirty=true;
  if(!active)return Promise.resolve();
  if(pending)return pending.promise;
  if(!dirty&&snapshot.inbox!==null&&now()-lastSuccess<30_000)return Promise.resolve();
  const task:Pending={controller:new AbortController(),promise:Promise.resolve()};
  pending=task;
  if(snapshot.inbox===null)publish({loading:true});
  const current=()=>active&&pending===task&&!task.controller.signal.aborted;
  task.promise=Promise.resolve().then(async()=>{
   try{
    while(current()){
     dirty=false;
     try{
      const inbox=await read(task.controller.signal);
      if(!current())return;
      if(dirty)continue;
      lastSuccess=now();publish({inbox,loading:false,error:''});
     }catch(error){
      if(!current())return;
      if(dirty)continue;
      report(error,'No se pudieron cargar las notificaciones.');
      dirty=true;
     }
     break;
    }
   }finally{if(pending===task)pending=null;}
  });
  return task.promise;
 };
 // Serialize distinct taps instead of dropping them while a read is pending.
 type ReadJob={id:string|undefined;scope:MemberNoticeScope|undefined;key:string;done:()=>void;promise:Promise<void>};
 const queued=new Map<string,ReadJob>();
 let draining=false;
 const drain=async()=>{
  if(draining||!active)return;
  draining=true;publish({marking:true,error:''});
  try{
   while(queued.size&&active){
    const batch=[...queued.values()];
    let failed:unknown=null,changed=false;
    for(const job of batch){
     if(!active)break;
     try{await write(job.id,job.scope);changed=true;}
     catch(error){failed=error;if(isDenied(error))break;}
    }
    // The server is the authority for counts and OS notification dismissal.
    if(changed&&active&&(failed===null||!isDenied(failed)))await refresh(true);
    if(failed!==null)report(failed,'No se pudo marcar como leído.');
    for(const job of batch){queued.delete(job.key);job.done();}
    if(failed!==null&&isDenied(failed))break;
   }
  }finally{
   // Never retain unsent actions from a suspended or revoked session.
   for(const job of queued.values())job.done();
   queued.clear();draining=false;publish({marking:false});
  }
 };
 const mark=(id?:string,scope?:MemberNoticeScope):Promise<void>=>{
  if(!active){publish({error:'Sin conexión. Vuelve a tocar la notificación al recuperar internet.'});return Promise.resolve();}
  const key=id?'id:'+id:'scope:'+(scope||'all');
  const old=queued.get(key);if(old)return old.promise;
  let done!:()=>void;
  const promise=new Promise<void>(resolve=>{done=resolve;});
  queued.set(key,{id,scope,key,done,promise});
  void drain();return promise;
 };
 return {getSnapshot,subscribe,setActive,refresh,mark};
}

export type MemberNoticeActivity={inbox:MemberNoticeInbox;loading:boolean;error:string;marking:boolean;refresh:(force?:boolean)=>Promise<void>;mark:(id?:string,scope?:MemberNoticeScope)=>Promise<void>};
