// Native upload UI state only: no new Chat session, WebSocket, queue or R2 transport.
// The existing Chat controller remains the single owner of message reconciliation.
import {useEffect,useRef,useState,type RefObject} from 'react';
import {File} from 'expo-file-system';
import {getChatMediaAvailability,type ChatSession,type ChatMessage} from '@havana/shared';
import {transferNativeVisualBatch,runNativeTransferStep} from './native-media-transfer';
import {prepareNativeChatFile,uploadNativeChatFile} from '../../services/native-chat-r2-upload';
import {seedConfirmedNativePhoto} from '../../storage/chatPhotoCache';
import type {NativeQueuedMedia} from './useNativeMediaSelection';
import {optimizeNativeChatVideo} from './native-chat-video-compression';
import {discardNativePendingMedia,loadNativePendingVoice,preserveNativePendingVoice,clearNativePendingVoice} from '../../storage/chatPendingMedia';

type Options={
 session:ChatSession|null;
 activeSession:RefObject<ChatSession|null>;
 selectedMedia:NativeQueuedMedia[];
 mediaUploadBusy:RefObject<boolean>;
 setMediaError:(message:string)=>void;
 confirmUploadedMedia:(id:string)=>void;
 commitPreparedVideo:(item:NativeQueuedMedia)=>Promise<void>;
 confirmMediaMessage:(media:NonNullable<ChatMessage['media']>,seq:number)=>void;
 syncLatest:RefObject<()=>void>;
};

export function useNativeChatMediaUpload({
 session,activeSession,selectedMedia,mediaUploadBusy,setMediaError,
 confirmUploadedMedia,commitPreparedVideo,confirmMediaMessage,syncLatest,
}:Options){
 const [mediaReady,setMediaReady]=useState(false);
 const [mediaUploading,setMediaUploading]=useState(false);
 const [mediaProgress,setMediaProgress]=useState(0);
 const [mediaEncoding,setMediaEncoding]=useState('');
 type VoiceDraft={uri:string;id:string;token:string};
 const voiceRef=useRef<VoiceDraft|null>(null);
 const [voiceDraft,setVoiceDraft]=useState<VoiceDraft|null>(null);
 const [voiceSending,setVoiceSending]=useState(false);
 const [voiceRestoring,setVoiceRestoring]=useState(true);
 const [voiceError,setVoiceError]=useState('');
 const voiceRequest=useRef<AbortController|null>(null);
 const batchRequest=useRef<AbortController|null>(null);
 useEffect(()=>{
  voiceRef.current=null;setVoiceDraft(null);setVoiceSending(false);setVoiceError('');setMediaUploading(false);setMediaProgress(0);setMediaEncoding('');
  let active=true;setVoiceRestoring(!!session);
  if(session){
   void loadNativePendingVoice(session.actorId).then(saved=>{
    if(active&&saved&&activeSession.current?.token===session.token&&!voiceRef.current){
     const item={uri:saved.uri,id:saved.id,token:session.token};
     voiceRef.current=item;setVoiceDraft(item);setVoiceError('Nota de voz recuperada. Puedes reintentar el envío.');
    }
   }).catch(()=>{if(active)setVoiceError('No se pudo leer la nota de voz guardada. No se borró el original.');})
    .finally(()=>{if(active)setVoiceRestoring(false);});
  }
  return()=>{active=false;voiceRequest.current?.abort();voiceRequest.current=null;
   batchRequest.current?.abort();batchRequest.current=null;mediaUploadBusy.current=false;};
 },[session?.token]);
 useEffect(()=>{
  if(!session){setMediaReady(false);return;}
  let active=true;
  void runNativeTransferStep('Disponibilidad multimedia',12_000,()=>getChatMediaAvailability(session)).then(enabled=>{
   if(active)setMediaReady(enabled);
  }).catch(()=>{if(active)setMediaReady(false);});
  return()=>{active=false;};
 },[session?.token]);

 async function sendVoice(uri:string,id:string):Promise<boolean>{
  if(!session||activeSession.current?.token!==session.token||voiceRequest.current||voiceRestoring)return false;
  const prior=voiceRef.current;
  if(prior&&prior.id!==id)return false;
  const item={uri,id,token:session.token};
  voiceRef.current=item;setVoiceDraft(item);setVoiceError('');
  // An explicit retry checks authorization/storage at the bounded start endpoint,
  // even if a previous availability GET failed during a network outage.
  let file:File;
  try{
   file=new File(uri);
   if(!file.exists||file.size<=0||file.size>3_000_000)throw Error('El audio está vacío o es mayor a 3 MB.');
  }catch(e){setVoiceError(e instanceof Error?e.message:'No se encontró la grabación.');return false;}
  const ctl=new AbortController();voiceRequest.current=ctl;
  // The shared media lock serializes R2 uploads only. Text can still be sent.
  const ownsMediaLock=!mediaUploadBusy.current;
  if(ownsMediaLock){mediaUploadBusy.current=true;setVoiceSending(true);}
  else setVoiceSending(true);
  const current=()=>voiceRequest.current===ctl&&activeSession.current?.token===item.token;
  let durable=false;
  try{
   try{
    const saved=await preserveNativePendingVoice(session.actorId,id,uri,current);
    if(!current())return false;
    item.uri=saved.uri;file=new File(saved.uri);durable=true;setVoiceDraft({...item});
   }catch{/* A disk failure does not stop the existing immediate send path. */}
   if(!current()||ctl.signal.aborted)return false;
   if(!ownsMediaLock){setVoiceError(durable?'Audio pendiente. Reintenta cuando termine la otra carga.':'Audio pendiente, no se pudo proteger para reiniciar.');return false;}
   const result=await uploadNativeChatFile(session,{
    id,kind:'audio',source:'camera',uri:item.uri,mimeType:'audio/mp4',
    sizeBytes:file.size,name:'Voz.m4a'
   },()=>{},ctl.signal);
   if(current()){
    confirmMediaMessage({assetId:result.id,kind:'audio',mimeType:'audio/mp4',sizeBytes:file.size,name:'Voz.m4a'},result.seq);
    voiceRef.current=null;setVoiceDraft(null);setVoiceError('');
    void clearNativePendingVoice(session.actorId,id).catch(()=>{});
    syncLatest.current();
   }
   return true;
  }catch(e){
   if(current())setVoiceError((e instanceof Error?e.message:'No se pudo enviar el audio. Reintenta.')+(durable?'':' No se pudo proteger para reiniciar.'));
   return false;
  }finally{
   // No old response may clear a new session's draft or update its interface.
   if(voiceRequest.current===ctl){if(ownsMediaLock)mediaUploadBusy.current=false;voiceRequest.current=null;setVoiceSending(false);}
  }
 }
 function discardVoice(){
  if(voiceRequest.current||voiceRestoring)return;
  const item=voiceRef.current;
  voiceRef.current=null;setVoiceDraft(null);setVoiceError('');
  if(session&&item)void clearNativePendingVoice(session.actorId,item.id).catch(()=>{});
 }
 async function sendSelectedMedia(){
  if(!session||activeSession.current?.token!==session.token||!selectedMedia.length||mediaUploadBusy.current)return;
  const ctl=new AbortController();batchRequest.current=ctl;
  const current=()=>batchRequest.current===ctl&&activeSession.current?.token===session.token;
  mediaUploadBusy.current=true;setMediaUploading(true);setMediaProgress(0);setMediaError('');
  // Existing batch owns all work. Only one encoder; next video can be
  // encoded while the previous video uses the two native network lanes.
  let compressionTail:Promise<void>=Promise.resolve();
  const preparedItems=new Map<string,NativeQueuedMedia>();
  const videos=selectedMedia.filter(item=>item.kind==='video');
  const prepare=async(item:NativeQueuedMedia):Promise<NativeQueuedMedia>=>{
   if(!item.videoInput)return item;
   const task=compressionTail.then(async()=>{
    const live=()=>current()&&!ctl.signal.aborted;
    if(!live())throw Error('Envío cancelado.');
    const n=videos.findIndex(video=>video.id===item.id)+1;
    let optimized:NativeQueuedMedia|undefined,committed=false;
    try{
     optimized=await optimizeNativeChatVideo(item,item.videoInput,live,percent=>{
      if(live())setMediaEncoding('Comprimiendo '+n+'/'+videos.length+(percent>=0?' · '+percent+' %':''));
     });
     if(!live())throw Error('Envío cancelado.');
     const next={...optimized,videoInput:undefined};
     await commitPreparedVideo(next);committed=true;
     return next;
    }finally{
     if(!committed&&optimized&&optimized.uri!==item.uri)discardNativePendingMedia({...optimized,posterUri:undefined});
     if(current())setMediaEncoding('');
    }
   });
   compressionTail=task.then(()=>{},()=>{});
   return task;
  };
  try{
   await transferNativeVisualBatch([...selectedMedia],{
    prepare:async(item,onSent)=>{
     const ready=await prepare(item);
     if(!current()||ctl.signal.aborted)throw Error('Envío cancelado.');
     preparedItems.set(item.id,ready);
     return prepareNativeChatFile(session,ready,(sent,total)=>onSent(sent/Math.max(1,total)*item.sizeBytes),ctl.signal);
    },
    progress:value=>{if(current())setMediaProgress(value);},
    confirmed:async(item,result)=>{
     if(!current())return;
     const ready=preparedItems.get(item.id)??item;
     const media={assetId:result.id,kind:ready.kind,mimeType:ready.mimeType,sizeBytes:ready.sizeBytes,name:ready.name};
     if(item.kind==='photo')await seedConfirmedNativePhoto(media,item.uri,session.actorId);
     if(!current())return;
     confirmMediaMessage(media,result.seq);
     confirmUploadedMedia(item.id);
    },
   },ctl.signal);
  }catch(e){
   if(current())setMediaError(e instanceof Error?e.message:'Se interrumpió la carga. Reintenta solo lo pendiente.');
  }finally{
   if(current()){syncLatest.current();mediaUploadBusy.current=false;batchRequest.current=null;setMediaUploading(false);setMediaEncoding('');}
  }
 }
 const cancelMediaUpload=()=>batchRequest.current?.abort();
 const cancelVoice=()=>voiceRequest.current?.abort();
 return {mediaReady,mediaUploading,mediaProgress,mediaEncoding,sendVoice,sendSelectedMedia,cancelMediaUpload,cancelVoice,
  voiceDraft:voiceDraft?.token===session?.token?voiceDraft:null,voiceSending,voiceRestoring,voiceError,discardVoice};
}
