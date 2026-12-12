import {useCallback,useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import {File,UploadType} from 'expo-file-system';
import {getMusicianDirectory,getTeamProfiles,MemberProfileApiError,
 HAVANA_V2_DEV_API_BASE_URL as API,openFamilyRealtime,FAMILY_WS_HANDSHAKE_TIMEOUT_MS,
 type MemberProfile} from '@havana/shared';

type Phase='checking'|'ready'|'missing'|'legacy'|'offline';
export function useNativeMemberProfile(token:string,actorId:string,watchHome:boolean,onFamilySignal?:(authoritative?:boolean)=>void){
 const [profiles,setProfiles]=useState<MemberProfile[]>([]);
 const [phase,setPhase]=useState<Phase>('checking');
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const [liveVersion,setLiveVersion]=useState(0);
 const request=useRef(0),active=useRef(true);
 const priorGrants=useRef(new Map<string,{version:string;url:string;issuedAt:number}>());
 const owner=useRef(token);
 if(owner.current!==token){owner.current=token;priorGrants.current.clear();}
 const refresh=useCallback(async()=>{
  const id=++request.current;
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   const next=await Promise.race([getTeamProfiles(token),new Promise<never>((_,reject)=>{
    timer=setTimeout(()=>reject(Error('Perfil sin respuesta')),8000);
   })]);
   if(!active.current||request.current!==id)return;
   const now=Date.now(),known=new Set(next.map(p=>p.actorId));
   for(const id of priorGrants.current.keys())if(!known.has(id))priorGrants.current.delete(id);
   const stable=next.map(p=>{
    if(!p.photoUrl||!p.photoVersion){priorGrants.current.delete(p.actorId);return p;}
    const previous=priorGrants.current.get(p.actorId);
    if(previous?.version===p.photoVersion&&now-previous.issuedAt<8*60*1000)return {...p,photoUrl:previous.url};
    priorGrants.current.set(p.actorId,{version:p.photoVersion,url:p.photoUrl,issuedAt:now});return p;
   });
   setProfiles(stable);
   setPhase(next.some(p=>p.actorId===actorId&&p.photoUrl)?'ready':'missing');
   setError('');
  }catch(e){
   if(!active.current||request.current!==id)return;
   if(e instanceof MemberProfileApiError&&e.status===404){
    try{
     const roster=await getMusicianDirectory(token);
     if(active.current&&request.current===id)
      setProfiles(roster.map(p=>({...p,photoUrl:null})));
    }catch{}
    if(!active.current||request.current!==id)return;
    setPhase('legacy');setError('');
   }else{
    if(e instanceof MemberProfileApiError&&(e.status===401||e.status===403)){priorGrants.current.clear();setProfiles([]);}
    setPhase('offline');
    setError('No se pudo consultar el perfil. Puedes seguir usando la aplicación.');
   }
  }finally{if(timer!==undefined)clearTimeout(timer);}
 },[token,actorId]);
 useEffect(()=>{
  active.current=true;setProfiles([]);setPhase('checking');void refresh();
  const subscription=AppState.addEventListener('change',state=>{
   if(state==='active')void refresh();
  });
  return()=>{active.current=false;++request.current;subscription.remove();};
 },[refresh]);
 // One notification-only family socket for the non-Chat shell, shared with Familia.
 useEffect(()=>{
  if(!watchHome)return;
  let alive=true,socket:WebSocket|null=null;
  let retry:ReturnType<typeof setTimeout>|null=null,watchdog:ReturnType<typeof setTimeout>|null=null;
  let delay=1000;
  const clear=()=>{
   if(retry){clearTimeout(retry);retry=null;}
   if(watchdog){clearTimeout(watchdog);watchdog=null;}
  };
  const connect=()=>{
   if(!alive||AppState.currentState!=='active'||socket)return;
   clear();
   try{
    const next=openFamilyRealtime(token,false,event=>{
     if(alive&&socket===next&&(event.type==='family.ready'||event.type==='family.invalidate')){
      onFamilySignal?.(event.type==='family.invalidate');void refresh();setLiveVersion(n=>n+1);
     }
    });
    socket=next;
    watchdog=setTimeout(()=>{
     if(!alive||socket!==next||next.readyState===WebSocket.OPEN)return;
     socket=null;try{next.close();}catch{}
     clear();
     if(AppState.currentState==='active'){
      retry=setTimeout(connect,delay);delay=Math.min(12000,delay*2);
     }
    },FAMILY_WS_HANDSHAKE_TIMEOUT_MS);
    next.onopen=()=>{if(socket===next){if(watchdog)clearTimeout(watchdog);watchdog=null;delay=1000;}};
    next.onclose=event=>{if(socket!==next)return;socket=null;clear();
     if(event.code===4003)onFamilySignal?.(true);
     if(alive&&AppState.currentState==='active'){
      retry=setTimeout(connect,delay);delay=Math.min(12000,delay*2);
     }
    };
    next.onerror=()=>{if(socket===next)next.close();};
   }catch{retry=setTimeout(connect,delay);delay=Math.min(12000,delay*2);}
  };
  const stop=()=>{clear();const previous=socket;socket=null;if(previous)previous.close();};
  connect();
  const sub=AppState.addEventListener('change',state=>{
   if(state==='active'){onFamilySignal?.();void refresh();connect();}else stop();
  });
  return()=>{alive=false;stop();sub.remove();};
 },[token,watchHome,refresh,onFamilySignal]);
 const choosePhoto=useCallback(async()=>{
  if(saving)return;
  setError('');
  setSaving(true);
  let prepared:File|undefined;
  try{
   const perm=await ImagePicker.requestMediaLibraryPermissionsAsync();
   if(!perm.granted)throw Error('Permite el acceso a tus fotografías.');
   const result=await ImagePicker.launchImageLibraryAsync({
    mediaTypes:['images'],allowsMultipleSelection:false,allowsEditing:true,
    aspect:[1,1],quality:1
   });
   if(result.canceled||!result.assets?.length)return;
   const asset=result.assets[0]!;
   const original=new File(asset.uri);
   if(!original.exists)throw Error('No se pudo abrir la fotografía.');
   // Any image the Android picker/decoder supports is accepted, then normalized
   // to the existing secure 512px JPEG avatar contract (never alter the original).
   let normalized:ImageManipulator.ImageResult;
   try{
    const side=Math.min(asset.width,asset.height);
    const actions:ImageManipulator.Action[]=side>0&&asset.width!==asset.height?
     [{crop:{originX:Math.floor((asset.width-side)/2),originY:Math.floor((asset.height-side)/2),width:side,height:side}},{resize:{width:512,height:512}}]:
     [{resize:{width:512,height:512}}];
    normalized=await ImageManipulator.manipulateAsync(asset.uri,actions,{compress:.84,format:ImageManipulator.SaveFormat.JPEG});
   }catch{throw Error('No se pudo preparar esta imagen. Elige otra fotografía.');}
   const file=new File(normalized.uri);prepared=file;
   if(!file.exists||!file.size||file.size>1_500_000||file.type!=='image/jpeg')
    throw Error('No se pudo preparar la fotografía para tu perfil.');
   const task=file.createUploadTask(API+'/api/profile/me/photo',{
    httpMethod:'PUT',uploadType:UploadType.BINARY_CONTENT,
    headers:{Authorization:'Bearer '+token,'Content-Type':'image/jpeg','Content-Length':String(file.size)}
   });
   try{
    const response=await task.uploadAsync();
    if(response.status<200||response.status>=300){
     let message='No se pudo guardar la fotografía.';
     try{message=JSON.parse(response.body).error||message;}catch{}
     throw Error(message);
    }
   }finally{task.release();}
   priorGrants.current.delete(actorId);
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo seleccionar la foto.');}
  finally{try{if(prepared?.exists)prepared.delete();}catch{}setSaving(false);}
 },[token,actorId,saving,refresh]);
 const own=profiles.find(p=>p.actorId===actorId);
 return {profiles,own,phase,error,saving,choosePhoto,refresh,liveVersion};
}
