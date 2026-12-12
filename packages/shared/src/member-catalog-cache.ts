// Disposable member-only catalogs. No network, polling, media or Chat ownership.
export type CatalogKey='calendar'|'repertoire'|'audio'|'book'|'family:directory'|`event:${string}`;
type Entry={key:CatalogKey;at:number;rows:unknown[]};
export type CatalogDisk={read:(token:string)=>Promise<unknown>;write:(token:string,value:Entry[]|null)=>Promise<void>};
export type CatalogResult<T>={data:T;offline:boolean};
export type CatalogLoader<T>=(loader:()=>Promise<T>,paint:(data:T)=>void,current:()=>boolean)=>Promise<CatalogResult<T>>;
const MAX_AGE=48*60*60*1000, MAX_CHARS=1_000_000, MAX_ENTRIES=26;
export const CATALOG_OFFLINE_LABEL='Sin conexión · información guardada';
function validKey(key:unknown):key is CatalogKey{
 return typeof key==='string'&&(key==='calendar'||key==='repertoire'||key==='audio'||key==='book'||key==='family:directory'||(key.startsWith('event:')&&key.length<=200));
}
function validRows(value:unknown):value is unknown[]{
 return Array.isArray(value)&&value.length<=10250&&value.every(row=>!!row&&typeof row==='object'&&typeof row.id==='string'&&typeof row.title==='string'&&
 ('date' in row?typeof row.date==='string':typeof row.artist==='string'&&typeof row.referenceUrl==='string'));
}
// The media catalogs contain only display metadata and stable content identities.
// Never write temporary capability URLs, bearer tokens or Admin originals.
function catalogRows(key:CatalogKey,value:unknown):unknown[]|null{
 if(key==='family:directory'){
  if(!Array.isArray(value)||value.length!==1)return null;
  const directory=value[0];
  if(!directory||directory.section!=='Familia HAVANA NICE'||typeof directory.mediaReady!=='boolean'||!Array.isArray(directory.albums)||directory.albums.length>500)return null;
  const albums=[];
  for(const a of directory.albums){
   if(!a||typeof a.actorId!=='string'||!a.actorId||typeof a.name!=='string'||
      !Number.isSafeInteger(a.photoCount)||a.photoCount<0||!Number.isSafeInteger(a.videoCount)||a.videoCount<0||typeof a.mediaReady!=='boolean')return null;
   albums.push({actorId:a.actorId,name:a.name,photoCount:a.photoCount,videoCount:a.videoCount,mediaReady:a.mediaReady,coverUrl:null,
    ...(typeof a.coverVersion==='string'&&/^[a-f0-9-]{36}$/i.test(a.coverVersion)?{coverVersion:a.coverVersion}:{}),
    ...(Number.isSafeInteger(a.coverSizeBytes)&&a.coverSizeBytes>0?{coverSizeBytes:a.coverSizeBytes}:{}),
    ...(a.coverMimeType==='image/jpeg'?{coverMimeType:'image/jpeg'}:{})});
  }
  return [{section:'Familia HAVANA NICE',mediaReady:directory.mediaReady,albums}];
 }
 if(key!=='audio'&&key!=='book')return validRows(value)?value:null;
 if(!Array.isArray(value)||value.length>10250)return null;
 const rows:unknown[]=[];
 for(const item of value){
  if(!item||typeof item!=='object'||typeof item.id!=='string'||!item.id||!Number.isSafeInteger(item.position))return null;
  if(key==='audio'){
   if(typeof item.title!=='string'||typeof item.artist!=='string'||typeof item.album!=='string'||typeof item.hasCover!=='boolean'||!Number.isSafeInteger(item.sizeBytes)||item.sizeBytes<=0)return null;
   rows.push({id:item.id,title:item.title,artist:item.artist,album:item.album,position:item.position,hasCover:item.hasCover,sizeBytes:item.sizeBytes,
    audioUrl:'',coverUrl:null,coverVersion:typeof item.coverVersion==='string'&&/^[a-f0-9]{64}$/.test(item.coverVersion)?item.coverVersion:null,
    ...(typeof item.mimeType==='string'&&/^audio\/[a-z0-9.+-]+$/i.test(item.mimeType)?{mimeType:item.mimeType}:{})});
  }else{
   if(item.published!==true||(item.fit!=='cover'&&item.fit!=='contain'))return null;
   rows.push({id:item.id,url:'',fit:item.fit,position:item.position,published:true,
    ...(typeof item.mediaVersion==='string'&&/^[a-f0-9]{64}$/.test(item.mediaVersion)?{mediaVersion:item.mediaVersion}:{}),
    ...(Number.isSafeInteger(item.readerSizeBytes)&&item.readerSizeBytes>0?{readerSizeBytes:item.readerSizeBytes}:{}),
    ...(typeof item.readerMimeType==='string'&&/^image\/[a-z0-9.+-]+$/i.test(item.readerMimeType)?{readerMimeType:item.readerMimeType}:{})});
  }
 }
 return rows;
}
function entries(value:unknown,now:number):Entry[]{
 try{
  if(!Array.isArray(value)||value.length>MAX_ENTRIES||JSON.stringify(value).length>MAX_CHARS)return [];
  const result:Entry[]=[];
  for(const row of value){
   if(!row||!validKey(row.key)||!Number.isFinite(row.at)||row.at>now||now-row.at>MAX_AGE)continue;
   const rows=catalogRows(row.key,row.rows);
   if(rows)result.push({key:row.key,at:row.at,rows});
  }
  return result;
 }catch{return [];}
}
export class MemberCatalogCache{
 private queue:Promise<unknown>=Promise.resolve();
 private epoch=0;
 private requests=new Map<CatalogKey,number>();
 private nextRequest=0;
 private owner:string|undefined;
 private hot:{rows:Entry[];at:number}|null=null;
 private disk:CatalogDisk;
 private now:()=>number;
 constructor(disk:CatalogDisk,now=()=>Date.now()){this.disk=disk;this.now=now;}
 private serial<T>(job:()=>Promise<T>):Promise<T>{
  const next=this.queue.catch(()=>{}).then(job);this.queue=next;return next;
 }
 private activate(token:string){
  if(this.owner!==token){this.owner=token;this.epoch++;this.requests.clear();this.hot=null;}
 }
 invalidate(token:string){
  this.activate(token);this.epoch++;this.requests.clear();this.hot=null;
  void this.serial(()=>this.disk.write(token,null)).catch(()=>{});
 }
 // Only a short, sanitized same-session RAM copy; network authorization and
 // the existing offline fallback rules remain authoritative.
 private async readEntries(token:string,epoch:number):Promise<Entry[]>{
  if(this.owner!==token||this.epoch!==epoch)return [];
  const now=this.now();
  if(this.hot&&now>=this.hot.at&&now-this.hot.at<10000)return this.hot.rows.filter(row=>now>=row.at&&now-row.at<=MAX_AGE);
  const rows=entries(await this.disk.read(token),now);
  if(this.owner!==token||this.epoch!==epoch)return [];
  this.hot={rows,at:now};return rows;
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
    const rows=(await this.readEntries(token,epoch)).find(x=>x.key===key)?.rows;
    if(valid()&&!finished&&rows){cached=rows as T;paint(cached);}
   }).catch(()=>{});
   try{
    const data=await fetchRows();finished=true;
    if(!owned())throw Error('Consulta cancelada');
    const rows=valid()?catalogRows(key,data):null;
    if(rows){
     const fresh:Entry={key,at:this.now(),rows};
     void this.serial(async()=>{
      if(!owned())return;
      const old=(await this.readEntries(token,epoch)).filter(x=>x.key!==key);
      if(!owned())return;
      const next=[fresh,...old.sort((a,b)=>b.at-a.at)].slice(0,MAX_ENTRIES);
      // Never truncate a list: omit the cache entry instead of inventing a partial catalog.
      while(next.length&&JSON.stringify(next).length>MAX_CHARS)next.pop();
      if(owned()){
       await this.disk.write(token,next);
       if(owned())this.hot={rows:next,at:this.now()};
      }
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
