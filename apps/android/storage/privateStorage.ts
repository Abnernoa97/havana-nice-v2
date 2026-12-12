// Single serialized storage boundary for sensitive SQLite records. Keep the
// installed keys and migrate in-place only after encrypt + decrypt verification.
import Storage from 'expo-sqlite/kv-store';
import {requireOptionalNativeModule} from 'expo';
type Vault={seal:(key:string,clear:string)=>Promise<string>;open:(key:string,sealed:string)=>Promise<string>};
const vault=requireOptionalNativeModule<Vault>('HavanaPrivateStorage');
const PREFIX='HNKS1:';
const tails=new Map<string,Promise<unknown>>();
function serial<T>(key:string,work:()=>Promise<T>):Promise<T>{
 const prior=tails.get(key)||Promise.resolve();
 const next=prior.catch(()=>{}).then(work);
 tails.set(key,next);
 void next.finally(()=>{if(tails.get(key)===next)tails.delete(key);}).catch(()=>{});
 return next;
}
function available():Vault{
 if(!vault)throw Error('Almacenamiento privado no disponible.');
 return vault;
}
async function verifiedEnvelope(key:string,clear:string):Promise<string>{
 const native=available(),sealed=await native.seal(key,clear);
 if(!sealed||await native.open(key,sealed)!==clear)throw Error('No se pudo verificar el almacenamiento privado.');
 return PREFIX+sealed;
}
export function readPrivateNativeRecord(key:string):Promise<string|null>{
 return serial(key,async()=>{
  const raw=await Storage.getItem(key);
  if(raw===null)return null;
  if(raw.startsWith(PREFIX))return available().open(key,raw.slice(PREFIX.length));
  // No removal, no new keys, no partially migrated session. A failed migration
  // leaves the old bytes untouched; a subsequent authorized launch can retry.
  const protectedValue=await verifiedEnvelope(key,raw);
  await Storage.setItem(key,protectedValue);
  return raw;
 });
}
export function writePrivateNativeRecord(key:string,clear:string|null):Promise<void>{
 return serial(key,async()=>{
  if(clear===null){await Storage.removeItem(key);return;}
  const native=available();
  const sealed=await native.seal(key,clear);
  if(!sealed)throw Error('No se pudo guardar el almacenamiento privado.');
  await Storage.setItem(key,PREFIX+sealed);
 });
}
