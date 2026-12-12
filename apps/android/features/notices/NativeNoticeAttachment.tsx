import React,{useEffect,useState} from 'react';
import {ActivityIndicator,Image,Pressable,StyleSheet,Text,View} from 'react-native';
import {getNoticeAttachment,type MemberNoticeAttachment} from '@havana/shared';
import NativeMediaFilm from '../shared/NativeMediaFilm';
export default function NativeNoticeAttachment({token,id,attachment,visible}:{token:string;id:string;attachment:MemberNoticeAttachment;visible:boolean}){
 const photo=attachment.kind==='photo';
 const [requested,setRequested]=useState(false),[retry,setRetry]=useState(0),[url,setUrl]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{
  setUrl('');setFailed(false);
  if(!(photo?visible:requested))return;
  let live=true;const abort=new AbortController();
  void getNoticeAttachment(token,id,abort.signal).then(result=>{if(live)setUrl(result.url);}).catch(()=>{if(live)setFailed(true);});
  return()=>{live=false;abort.abort();};
 },[token,id,photo,visible,requested,retry]);
 return <View style={s.root}>
  {url&&!failed?(photo?<Image source={{uri:url,cache:'default'}} style={s.photo} resizeMode="contain" fadeDuration={0} onError={()=>setFailed(true)}/>:<View style={s.film}><NativeMediaFilm url={url} posterUrl={null}/></View>):
   failed?<Pressable onPress={()=>setRetry(n=>n+1)}><Text style={s.action}>Volver a cargar archivo</Text></Pressable>:
   photo||requested?<ActivityIndicator color="#315843"/>:<Pressable accessibilityRole="button" onPress={()=>setRequested(true)}><Text style={s.action}>▶ Reproducir video</Text></Pressable>}
 </View>;
}
const s=StyleSheet.create({root:{width:'100%',borderRadius:10,overflow:'hidden',backgroundColor:'#f1f1eb',minHeight:48,justifyContent:'center'},photo:{width:'100%',height:210},film:{height:210,backgroundColor:'#17271f'},action:{padding:14,color:'#153d31',fontWeight:'700'}});
