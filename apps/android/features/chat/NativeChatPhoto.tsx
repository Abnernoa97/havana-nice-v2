// Photos only: verified original cache, image aspect ratio, fullscreen modal.
// Video and upload never run here.
import React,{useEffect,useState} from 'react';
import {ActivityIndicator,Image,Modal,Pressable,Text,View} from 'react-native';
import type {ChatMessage,ChatSession} from '@havana/shared';
import {photoPath,cacheWholePhoto} from '../../storage/chatPhotoCache';
import {requestNativeChatMediaUrl} from './native-chat-media-grant';
type Media=NonNullable<ChatMessage['media']>;
const photoRatios=new Map<string,number>();

export default function NativeChatPhoto({
 media,session,width,screenWidth,screenHeight,compact=false,onOpen
}:{media:Media;session:ChatSession;width:number;screenWidth:number;screenHeight:number;compact?:boolean;onOpen?:(assetId:string)=>void}){
 const [photo,setPhoto]=useState('');
 const [ratio,setRatio]=useState(1);
 const [enlarged,setEnlarged]=useState(false);
 const [error,setError]=useState('');
 const height=Math.max(1,Math.min(Math.round(screenHeight*.42),Math.round(width/ratio)));
 const displayWidth=Math.max(1,Math.min(width,Math.round(height*ratio)));

 useEffect(()=>{
   let active=true;
   const abort=new AbortController();
   setPhoto('');setRatio(1);setError('');setEnlarged(false);
   const display=(uri:string)=>{
     // Display verified on-disk originals immediately; size detection happens
     // in parallel instead of blocking the image's first render.
     if(!active)return;
     setPhoto(uri);
     // Square mosaic cells do not use the original aspect ratio.
     if(compact)return;
     const key=media.assetId+':'+media.sizeBytes;
     const known=photoRatios.get(key);
     if(known){setRatio(known);return;}
     Image.getSize(uri,(w,h)=>{
       if(active){
         const next=w>0&&h>0?w/h:1;
         photoRatios.set(key,next);
         if(photoRatios.size>100)photoRatios.delete(photoRatios.keys().next().value!);
         setRatio(next);
       }
     },()=>{if(active){setPhoto('');setError('No se pudo visualizar la fotografía');}});
   };
   void (async()=>{
     const cached=photoPath(media,session.actorId);
     if(cached.exists&&cached.size===media.sizeBytes){
       display(cached.uri);return;
     }
     // Only request a grant when the verified original is not already cached.
     const signed=await requestNativeChatMediaUrl(media.assetId,session.token,abort.signal);
     if(!active||abort.signal.aborted)return;
     const local=await cacheWholePhoto(media,signed,session.actorId);
     if(active)display(local);
   })().catch(()=>{if(active&&!abort.signal.aborted)setError('Archivo no disponible');});
   return()=>{active=false;abort.abort();};
 },[media.assetId,media.sizeBytes,media.mimeType,session.token,compact]);

 return <>
   {photo?
     <Pressable accessibilityLabel="Ampliar fotografía" accessibilityRole="button"
       onPress={()=>onOpen?onOpen(media.assetId):setEnlarged(true)}
       style={compact?{width:'100%',height:'100%'}:undefined}>
       <Image source={{uri:photo}} fadeDuration={0} resizeMode={compact?'cover':'contain'}
         style={compact?{width:'100%',height:'100%',borderRadius:5}:{width:displayWidth,height,borderRadius:12}}/>
     </Pressable>:
     error?(compact?<Pressable accessibilityRole="button" accessibilityLabel="Abrir fotografía original"
       onPress={()=>onOpen?.(media.assetId)}
       style={{width:'100%',height:'100%',backgroundColor:'#e7e2da',borderRadius:5,alignItems:'center',justifyContent:'center',padding:6}}>
       <Text style={{color:'#7c4141',fontSize:11,textAlign:'center'}}>Abrir original</Text>
     </Pressable>:<Text style={{color:'#7c4141'}}>{error}</Text>):
     <View style={[{alignItems:'center',justifyContent:'center'},compact?{width:'100%',height:'100%',borderRadius:5,backgroundColor:'#e7e2da'}:{width,height:92}]}>
       <ActivityIndicator color="#77736d"/>
     </View>}
   <Modal visible={!onOpen&&enlarged&&!!photo} animationType="fade" transparent
     statusBarTranslucent onRequestClose={()=>setEnlarged(false)}>
     <View style={{flex:1,backgroundColor:'#101010',justifyContent:'center',alignItems:'center'}}>
       <Image source={{uri:photo}} resizeMode="contain"
         style={{width:screenWidth,height:screenHeight}}/>
       <Pressable onPress={()=>setEnlarged(false)} accessibilityRole="button"
         accessibilityLabel="Cerrar fotografía ampliada"
         style={{position:'absolute',top:45,right:18,paddingHorizontal:15,paddingVertical:8,
           borderRadius:24,backgroundColor:'#222'}}>
         <Text style={{fontSize:26,color:'#fff'}}>×</Text>
       </Pressable>
     </View>
   </Modal>
 </>;
}
