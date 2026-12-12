import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Modal,Pressable,StyleSheet,Text,View} from 'react-native';
import {getNoticeAttachment,type MemberNoticeAttachment} from '@havana/shared';
import NativeMediaFilm from '../shared/NativeMediaFilm';
import type {createNoticePhotoPool} from './native-notice-inbox';

export default function NativeNoticeAttachment({token,id,attachment,visible,photoPool}:{token:string;id:string;attachment:MemberNoticeAttachment;visible:boolean;photoPool:ReturnType<typeof createNoticePhotoPool>}){
 const photo=attachment.kind==='photo';
 const [open,setOpen]=useState(false),[requested,setRequested]=useState(false),[retry,setRetry]=useState(0);
 const [url,setUrl]=useState(()=>photo?photoPool.peek(id)?.url||'':''),[failed,setFailed]=useState(false),[ratio,setRatio]=useState(16/9),[width,setWidth]=useState(0);
 const expires=useRef(photo?photoPool.peek(id)?.expiresAt||0:0);
 useEffect(()=>{
  setFailed(false);
  if(!photo){setUrl('');expires.current=0;}
  if(!(photo?visible:requested))return;
  let live=true;const abort=new AbortController();
  const work=photo?photoPool.get(id):getNoticeAttachment(token,id,abort.signal);
  void work.then(result=>{if(live){expires.current=result.expiresAt;setUrl(result.url);}}).catch(()=>{if(live){setUrl('');setFailed(true);}});
  return()=>{live=false;abort.abort();};
 },[token,id,photo,visible,requested,retry,photoPool]);
 const reload=()=>{if(photo)photoPool.invalidate(id);setRetry(n=>n+1);};
 const show=()=>{
  if(photo&&url&&expires.current<=Date.now()+15_000)reload();
  if(!photo){if(requested&&expires.current<=Date.now()+15_000)setRetry(n=>n+1);setRequested(true);}
  setOpen(true);
 };
 const previewWidth=Math.min(width,340*ratio);
 const close=()=>{setOpen(false);if(!photo)setRequested(false);};
 return <View style={s.root} onLayout={e=>setWidth(e.nativeEvent.layout.width)}>
  {photo?(url&&!failed?<Pressable accessibilityRole="button" accessibilityLabel="Abrir fotografía a pantalla completa" onPress={show}
    style={{width:previewWidth||'100%',aspectRatio:ratio,maxHeight:340}}>
    <Image source={{uri:url,cache:'force-cache'}} style={s.photo} resizeMode="contain" fadeDuration={0}
     onLoad={e=>{const {width:w,height:h}=e.nativeEvent.source;if(w>0&&h>0)setRatio(w/h);}}
     onError={()=>setFailed(true)}/>
   </Pressable>:failed?<Pressable onPress={reload}><Text style={s.action}>Volver a cargar archivo</Text></Pressable>:<View style={s.pending}><ActivityIndicator color="#315843"/></View>):
   <Pressable accessibilityRole="button" onPress={show}><Text style={s.action}>▶ Reproducir video</Text></Pressable>}
  <Modal visible={open} animationType="fade" presentationStyle="fullScreen" onRequestClose={close}>
   <View style={s.viewer}>
    {url&&!failed?(photo?<Image source={{uri:url,cache:'force-cache'}} style={s.fullPhoto} resizeMode="contain" fadeDuration={0} onError={()=>setFailed(true)}/>:<NativeMediaFilm url={url} posterUrl={null}/>):
     failed?<Pressable onPress={reload}><Text style={s.retry}>Volver a cargar archivo</Text></Pressable>:<ActivityIndicator color="#fff"/>}
    <Pressable accessibilityRole="button" accessibilityLabel="Cerrar visor" onPress={close} style={s.close}><Text style={s.closeText}>✕</Text></Pressable>
   </View>
  </Modal>
 </View>;
}
const s=StyleSheet.create({
 root:{width:'100%',minHeight:40,alignItems:'center',justifyContent:'center'},
 pending:{width:'100%',aspectRatio:16/9,maxHeight:340,alignItems:'center',justifyContent:'center',backgroundColor:'#f1f4ee',borderRadius:9},
 photo:{width:'100%',height:'100%'},action:{padding:12,color:'#153d31',fontWeight:'700'},
 viewer:{flex:1,backgroundColor:'#000',alignItems:'center',justifyContent:'center'},
 fullPhoto:{width:'100%',height:'100%'},retry:{color:'#fff',padding:18},
 close:{position:'absolute',top:16,right:14,zIndex:5,width:46,height:46,borderRadius:23,backgroundColor:'#333b',alignItems:'center',justifyContent:'center'},
 closeText:{color:'#fff',fontSize:22}
});
