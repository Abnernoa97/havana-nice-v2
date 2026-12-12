import {useEffect,useLayoutEffect} from 'react';
import {configureMemberActivityStorage,setMemberActivitySession,setMemberActivityForeground} from '@havana/shared';
const KEY='havana-v2-member-activity-v1';
async function key(token:string){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(KEY+':'+token));
 return crypto.subtle.importKey('raw',digest,'AES-GCM',false,['encrypt','decrypt']);
}
function bytes(value:string){return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}
function base64(value:Uint8Array){let text='';for(const v of value)text+=String.fromCharCode(v);return btoa(text);}
configureMemberActivityStorage({
 async read(token){
  const raw=localStorage.getItem(KEY);if(!raw||raw.length>200000)return [];
  try{const row=JSON.parse(raw);const payload=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(row.iv)},await key(token),bytes(row.payload));return JSON.parse(new TextDecoder().decode(payload));}catch{return [];}
 },
 async write(token,events){
  if(!events.length){
   const raw=localStorage.getItem(KEY);if(!raw)return;
   try{const row=JSON.parse(raw);await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(row.iv)},await key(token),bytes(row.payload));if(localStorage.getItem(KEY)===raw)localStorage.removeItem(KEY);}catch{}
   return;
  }
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(token),new TextEncoder().encode(JSON.stringify(events)));
  localStorage.setItem(KEY,JSON.stringify({iv:base64(iv),payload:base64(new Uint8Array(payload))}));
 }
});

export function usePwaMemberActivity(token:string){
 useLayoutEffect(()=>{setMemberActivitySession(token,'iphone');},[token]);
 useEffect(()=>{
  const resume=()=>setMemberActivityForeground(!document.hidden&&navigator.onLine);
  resume();window.addEventListener('online',resume);window.addEventListener('offline',resume);
  document.addEventListener('visibilitychange',resume);
  return()=>{window.removeEventListener('online',resume);window.removeEventListener('offline',resume);document.removeEventListener('visibilitychange',resume);setMemberActivityForeground(false);};
 },[]);
}
