// Disposable member-only catalogs. No network, polling, media or Chat ownership.
export type CatalogKey='calendar'|'repertoire'|`event:${string}`;
type Entry={key:CatalogKey;at:number;rows:unknown[]};
export type CatalogDisk={read:(token:string)=>Promise<unknown>;write:(token:string,value:Entry[]|null)=>Promise<void>};
export type CatalogResult<T>={data:T;offline:boolean};
export type CatalogLoader<T>=(loader:()=>Promise<T>,paint:(data:T)=>void,current:()=>boolean)=>Promise<CatalogResult<T>>;
const MAX_AGE=48*60*60*1000, MAX_CHARS=1_000_000, MAX_ENTRIES=26;
export const CATALOG_OFFLINE_LABEL='Sin conexión · información guardada';
function validKey(key:unknown):key is CatalogKey{
 return typeof key==='string'&&(key==='calendar'||key==='repertoire'||(key.startsWith('event:')&&key.length<=200));
}
function validRows(value:unknown):value is unknown[]{
 return Array.isArray(value)&&value.length<=10250&&value.every(row=>!!row&&typeof row==='object'&&typeof row.id==='string'&&typeof row.title==='string'&&
 ('date' in row?typeof row.date==='string':typeof row.artist==='string'&&typeof row.referenceUrl==='string'));
}
function entries(value:unknown,now:number):Entry[]{
 try{
  if(!Array.isArray(value)||value.length>MAX_ENTRIES||JSON.stringify(value).length>MAX_CHARS)return [];
  return value.filter((row):row is Entry=>!!row&&validKey(row.key)&&Number.isFinite(row.at)&&row.at<=now&&now-row.at<=MAX_AGE&&validRows(row.rows));
 }catch{return [];}
}
export class MemberCatalogCache{
 private queue:Promise<unknown>=Promise.resolve();
 private epoch=0;
 private requests=new Map<CatalogKey,number>();
 private nextRequest=0;
 private owner:string|undefined;
 private disk:CatalogDisk;
 private now:()=>number;
 constructor(disk:CatalogDisk,now=()=>Date.now()){this.disk=disk;this.now=now;}
 private serial<T>(job:()=>Promise<T>):Promise<T>{
  const next=this.queue.catch(()=>{}).then(job);this.queue=next;return next;
 }
 private activate(token:string){
  if(this.owner!==token){this.owner=token;this.epoch++;this.requests.clear();}
 }
 invalidate(token:string){
  this.activate(token);this.epoch++;this.requests.clear();
  void this.serial(()=>this.disk.write(token,null)).catch(()=>{});
 }
 // Session changes and confirmed assignment invalidations cancel old disk work.
 loader<T>(token:string,key:CatalogKey):CatalogLoader<T>{
  return async(fetchRows,paint,current)=>{
   if(!current())throw Error('Consulta cancelada');
   this.activate(token);
   const epoch=this.epoch,request=++this.nextRequest;
   this.requests.set(key,request);
   const owned=()=>this.owner===token&&this.epoch===epoch&&this.requests.get(key)===request;
   const valid=()=>owned()&&current();
   let finished=false,cached:T|undefined;
   const read=this.serial(async()=>{
    if(!valid())return;
    const rows=entries(await this.disk.read(token),this.now()).find(x=>x.key===key)?.rows;
    if(valid()&&!finished&&rows){cached=rows as T;paint(cached);}
   }).catch(()=>{});
   try{
    const data=await fetchRows();finished=true;
    if(!owned())throw Error('Consulta cancelada');
    if(valid()&&validRows(data)){
     const fresh:Entry={key,at:this.now(),rows:data};
     void this.serial(async()=>{
      if(!owned())return;
      const old=entries(await this.disk.read(token),this.now()).filter(x=>x.key!==key);
      if(!owned())return;
      const next=[fresh,...old.sort((a,b)=>b.at-a.at)].slice(0,MAX_ENTRIES);
      // Never truncate a list: omit the cache entry instead of inventing a partial catalog.
      while(next.length&&JSON.stringify(next).length>MAX_CHARS)next.pop();
      if(owned())await this.disk.write(token,next);
     }).catch(()=>{});
    }
    return {data,offline:false};
   }catch(error){
    // Only actual transport failure can fall back. HTTP/permission/parse errors
    // remain authoritative, and may not expose previously assigned dates.
    if(!owned())throw error;
    if(error instanceof TypeError&&/network|fetch|load failed|offline|internet|connection/i.test(error.message)){
     let timer:ReturnType<typeof setTimeout>|undefined;
     try{await Promise.race([read,new Promise<void>(resolve=>{timer=setTimeout(resolve,150);})]);}
     finally{if(timer!==undefined)clearTimeout(timer);}
     finished=true;
     if(valid()&&cached!==undefined)return {data:cached,offline:true};
    }else{
     finished=true;
     if(valid())this.invalidate(token);
    }
    throw error;
   }
  };
 }
}
