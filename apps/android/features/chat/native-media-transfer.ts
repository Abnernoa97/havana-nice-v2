// Native Chat only. Bound every network step, even if a transport ignores abort.
// A timeout never claims that a remote write was rolled back: retry the same ID.
export async function runNativeTransferStep<T>(label:string,timeoutMs:number,
 work:(signal:AbortSignal)=>Promise<T>,owner?:AbortSignal):Promise<T>{
 const ctl=new AbortController();
 let timer:ReturnType<typeof setTimeout>|undefined;
 let cleanup=()=>{};
 const interrupted=new Promise<never>((_,reject)=>{
  const fail=(message:string)=>{reject(Error(message));ctl.abort();};
  const cancel=()=>fail('Envío cancelado por cambio de acceso.');
  if(owner?.aborted){cancel();return;}
  if(owner){owner.addEventListener('abort',cancel,{once:true});cleanup=()=>owner.removeEventListener('abort',cancel);}
  timer=setTimeout(()=>fail(label+': la conexión tardó demasiado. Reintenta el mismo archivo.'),timeoutMs);
 });
 try{return await Promise.race([interrupted,Promise.resolve().then(()=>{
  if(ctl.signal.aborted)throw Error('Envío cancelado.');
  return work(ctl.signal);
 })]);}
 finally{if(timer!==undefined)clearTimeout(timer);cleanup();}
}

// Single global video-range scheduler. Queued work does not start its network
// deadline until admitted. Never cancel healthy in-flight ranges when reducing
// concurrency. Measure aggregate goodput, not the sum of individual Mbps.
type RangeSample={bytes:number;elapsedMs:number};
type RangeJob={start:()=>void;cancel:()=>void};
export class NativeVideoRangeScheduler {
 private limit=2;
 private active=0;
 private readonly queue:RangeJob[]=[];
 private began=0;
 private bytes=0;
 private samples=0;
 private baseline=0;
 private probing=false;
 private cooldown=0;
 private idleAt=0;
 private readonly clock:()=>number;
 constructor(clock:()=>number=Date.now){this.clock=clock;}
 get concurrency(){return this.limit;}
 private resetWindow(){this.began=this.clock();this.bytes=0;this.samples=0;}
 private drain(){
  while(this.active<this.limit&&this.queue.length){
   const job=this.queue.shift()!;
   job.start();
  }
  if(!this.active&&!this.queue.length)this.idleAt=this.clock();
 }
 private settled(sample:RangeSample|null){
  const saturated=this.active>=this.limit;
  this.active--;
  if(!sample){
   this.limit=Math.max(1,Math.floor(this.limit/2));
   this.baseline=0;this.probing=false;this.cooldown=6;this.resetWindow();
  }else if(saturated){
   this.bytes+=sample.bytes;this.samples++;
   const elapsed=this.clock()-this.began;
   if(this.samples>=3&&elapsed>=1000){
    const rate=this.bytes/elapsed;
    if(this.probing){
     if(rate<this.baseline*1.10){this.limit=Math.max(1,this.limit-1);this.cooldown=6;}
     else this.baseline=rate;
     this.probing=false;
    }else if(this.cooldown>0){
     this.cooldown=Math.max(0,this.cooldown-this.samples);
    }else if(this.limit<4){
     this.baseline=rate;this.limit++;this.probing=true;
    }
    this.resetWindow();
   }
  }else{
   // A partially filled lane is not evidence that the network slowed down.
   this.baseline=0;this.probing=false;this.resetWindow();
  }
  this.drain();
 }
 run(work:()=>Promise<RangeSample>,signal?:AbortSignal):Promise<RangeSample>{
  if(signal?.aborted)return Promise.reject(Error('Envío cancelado.'));
  if(!this.active&&!this.queue.length){
   if(this.clock()-this.idleAt>30_000){this.limit=2;this.cooldown=0;this.baseline=0;this.probing=false;}
   this.resetWindow();
  }
  return new Promise<RangeSample>((resolve,reject)=>{
   const job:RangeJob={
    cancel:()=>{
     const index=this.queue.indexOf(job);
     if(index<0)return;
     this.queue.splice(index,1);signal?.removeEventListener('abort',job.cancel);
     reject(Error('Envío cancelado.'));this.drain();
    },
    start:()=>{
     signal?.removeEventListener('abort',job.cancel);
     if(signal?.aborted){reject(Error('Envío cancelado.'));return;}
     this.active++;
     void Promise.resolve().then(work).then(sample=>{
      this.settled(sample);resolve(sample);
     },error=>{
      // User cancellation is not a measurement of link quality.
      if(signal?.aborted){this.active--;this.resetWindow();this.drain();}
      else this.settled(null);
      reject(error);
     });
    },
   };
   this.queue.push(job);signal?.addEventListener('abort',job.cancel,{once:true});
   if(signal?.aborted)job.cancel();else this.drain();
  });
 }
}

export type NativePreparedMedia={publish:()=>Promise<{id:string;seq:number}>};
// Two adjacent same-kind files may prepare at once. Video encoding is serial
// and the shared scheduler bounds all video requests to one–four. Publish in original
// selection order, retain unconfirmed originals, and never abandon a sibling task.
export async function transferNativeVisualBatch<T extends {id:string;kind:string;sizeBytes:number}>(
 items:readonly T[],ops:{
  prepare:(item:T,progress:(bytes:number)=>void)=>Promise<NativePreparedMedia>;
  confirmed:(item:T,result:{id:string;seq:number})=>void|Promise<void>;
  progress:(percent:number)=>void;
 },signal:AbortSignal):Promise<void>{
 const total=items.reduce((sum,item)=>sum+item.sizeBytes,0);
 const bytes=new Map<string,number>();
 let previous=-1;
 const report=()=>{
  const value=Math.min(99,Math.floor(100*[...bytes.values()].reduce((a,b)=>a+b,0)/Math.max(1,total)));
  if(!signal.aborted&&value>previous){previous=value;ops.progress(value);}
 };
 const ensure=()=>{if(signal.aborted)throw Error('Envío cancelado.');};
 for(let i=0;i<items.length;){
  ensure();
  const count=items[i+1]&&items[i]?.kind===items[i+1]?.kind?2:1;
  const group=items.slice(i,i+count);
  const pending=group.map(item=>Promise.resolve().then(()=>ops.prepare(item,sent=>{
   if(!Number.isFinite(sent)||signal.aborted)return;
   bytes.set(item.id,Math.max(bytes.get(item.id)||0,Math.min(item.sizeBytes,Math.max(0,sent))));report();
  })).then(value=>({ok:true as const,value}),error=>({ok:false as const,error})));
  try{
   for(let n=0;n<group.length;n++){
    const item=group[n]!,prepared=await pending[n]!;
    ensure();if(!prepared.ok)throw prepared.error;
    const result=await prepared.value.publish();ensure();
    await ops.confirmed(item,result);bytes.set(item.id,item.sizeBytes);report();
   }
  }finally{await Promise.all(pending);}
  i+=count;
 }
 ensure();ops.progress(100);
}
