// One purpose: receive a short-lived authenticated read URL.
// No persistent credentials or private URLs are stored by this module.
import {HAVANA_V2_DEV_API_BASE_URL as API} from '@havana/shared';
export async function requestNativeChatMediaUrl(
 assetId:string,token:string,signal:AbortSignal
):Promise<string>{
 const response=await fetch(API+'/api/chat/media/'+encodeURIComponent(assetId)+'/grant',{
   headers:{Authorization:'Bearer '+token},signal,
 });
 if(!response.ok)throw Error('Archivo no disponible.');
 const grant=await response.json() as {url?:unknown};
 const url=typeof grant.url==='string'?grant.url:'';
 if(!url.startsWith(API+'/api/chat/media/'))throw Error('Archivo no disponible.');
 return url;
}

// Reuse a playback grant briefly within its authorized session, so the
// native decoder can reuse its own downloaded ranges. Never persist a grant
// in our application storage. The regular photo, poster and upload paths stay intact.
const VIDEO_GRANT_MS=2*60*1000,VIDEO_GRANT_LIMIT=24;
const videoGrants=new Map<string,{url:string;at:number}>();
let videoOwner:string|undefined;
export function keepNativeVideoGrantOwner(token:string|undefined){
 if(videoOwner!==token){videoOwner=token;videoGrants.clear();}
}
export async function requestNativeChatVideoUrl(assetId:string,token:string,signal:AbortSignal):Promise<string>{
 if(signal.aborted)throw Error('Consulta cancelada');
 keepNativeVideoGrantOwner(token);
 const prior=videoGrants.get(assetId);
 if(prior&&Date.now()-prior.at<VIDEO_GRANT_MS)return prior.url;
 const url=await requestNativeChatMediaUrl(assetId,token,signal);
 if(signal.aborted||videoOwner!==token)throw Error('Consulta cancelada');
 videoGrants.delete(assetId);videoGrants.set(assetId,{url,at:Date.now()});
 while(videoGrants.size>VIDEO_GRANT_LIMIT)videoGrants.delete(videoGrants.keys().next().value!);
 return url;
}
