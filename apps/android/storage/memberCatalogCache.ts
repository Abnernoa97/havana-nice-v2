import Storage from 'expo-sqlite/kv-store';
import {MemberCatalogCache} from '@havana/shared';
const KEY='havana-v2-member-catalogs-v1';
// One private sandbox record. Exact authorized session ownership; no data shared
// between musicians. The existing Chat session remains the only access owner.
export const nativeCatalogCache=new MemberCatalogCache({
 async read(token){
  const raw=await Storage.getItem(KEY);if(!raw||raw.length>1_100_000)return null;
  const row=JSON.parse(raw);return row?.owner===token?row.entries:null;
 },
 async write(token,value){
  if(value===null){await Storage.removeItem(KEY);return;}
  await Storage.setItem(KEY,JSON.stringify({owner:token,entries:value}));
 }
});
