import {readPrivateNativeRecord,writePrivateNativeRecord} from './privateStorage';
import {MemberCatalogCache,type CatalogLoader,type FamilyDirectory} from '@havana/shared';
const KEY='havana-v2-member-catalogs-v1';
// One private sandbox record. Exact authorized session ownership; no data shared
// between musicians. The existing Chat session remains the only access owner.
export const nativeCatalogCache=new MemberCatalogCache({
 async read(token){
  const raw=await readPrivateNativeRecord(KEY);if(!raw||raw.length>1_100_000)return null;
  const row=JSON.parse(raw);return row?.owner===token?row.entries:null;
 },
 async write(token,value){
  if(value===null){const raw=await readPrivateNativeRecord(KEY);if(raw&&JSON.parse(raw)?.owner===token)await writePrivateNativeRecord(KEY,null);return;}
  await writePrivateNativeRecord(KEY,JSON.stringify({owner:token,entries:value}));
 }
});


// Family uses a separate record: a roster notification must not wipe the
// authorized Calendar, Repertoire, BOOK or Audio catalog.
const FAMILY_KEY='havana-v2-family-directory-v1';
const familyDisk=new MemberCatalogCache({
 async read(token){
  const raw=await readPrivateNativeRecord(FAMILY_KEY);if(!raw||raw.length>1_100_000)return null;
  const row=JSON.parse(raw);return row?.owner===token?row.entries:null;
 },
 async write(token,value){
  if(value===null){
   const raw=await readPrivateNativeRecord(FAMILY_KEY);
   if(raw&&JSON.parse(raw)?.owner===token)await writePrivateNativeRecord(FAMILY_KEY,null);
   return;
  }
  await writePrivateNativeRecord(FAMILY_KEY,JSON.stringify({owner:token,entries:value}));
 }
});
export function nativeFamilyDirectoryLoader(token:string):CatalogLoader<FamilyDirectory>{
 return async(fetchRows,_paint,current)=>{
  // Never paint stale Family metadata while an online authorization is pending.
  // Only a transport failure may expose the previously authorized disk snapshot.
  const result=await familyDisk.loader<FamilyDirectory[]>(token,'family:directory')(
   async()=>[await fetchRows()],()=>{},current);
  const directory=result.data[0];
  if(!directory)throw Error('No se pudo abrir Familia HAVANA NICE.');
  return {data:directory,offline:result.offline};
 };
}
export function invalidateNativeFamilyDirectory(token:string){familyDisk.invalidate(token);}
