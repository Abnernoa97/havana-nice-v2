import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,Modal,Pressable,StatusBar,StyleSheet,Text,View} from 'react-native';
import {setAudioModeAsync,useAudioPlaylist,useAudioPlaylistStatus} from 'expo-audio';
import {getAudioTracks,clearAudioTracksCache,privateAudioUrl,logMemberActivity,createAudioActivityTracker,AudioApiError,type AudioTrack} from '@havana/shared';
import NativeAudioEditorialView from './NativeAudioEditorialView';
import {nativeCatalogCache} from '../../storage/memberCatalogCache';
import {publishNativeAudio,registerNativeAudioHandlers,clearNativeAudio} from './nativeAudioStore';
import {pruneOldRetainedAudio,retainedAudio,retainListenedAudio} from '../../storage/memberAudioCache';

// Expo Audio owns the *only* native player and Android MediaSession.
// The shared editorial WebView surfaces are strictly presentation/gesture layers.
// This stays mounted while the member navigates; Chat and BOOK are untouched.
export default function NativeAudio({token,owner,visible,onClose}:{
 token:string;owner:string;visible:boolean;onClose:()=>void;
}){
 const [tracks,setTracks]=useState<AudioTrack[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const player=useAudioPlaylist({sources:[],loop:'all'});
 const status=useAudioPlaylistStatus(player);
 const index=Math.max(0,status.currentIndex||0);
 const current=tracks[index]||null;
 const observedPlayback=useRef(createAudioActivityTracker());
 useEffect(()=>{
  observedPlayback.current.sample(token,current?.id||'',!!status.playing,status.currentTime||0,Date.now(),
   (owner,id,observation)=>{void logMemberActivity(owner,'audio.listen',id,'android',observation);});
 },[token,current?.id,status.playing,status.currentTime]);
 const lastRecorded=useRef<{id:string;at:number}>({id:'',at:0});
 const listened=useRef(new Set<string>());
 const optionalDownload=useRef<AbortController|null>(null);
 const [foreground,setForeground]=useState(AppState.currentState==='active');
 useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state!=='active')optionalDownload.current?.abort();setForeground(state==='active');});return()=>{sub.remove();optionalDownload.current?.abort();};},[]);
 useEffect(()=>{pruneOldRetainedAudio();},[]);
 useEffect(()=>{
  if(status.playing&&current){listened.current.add(current.id);optionalDownload.current?.abort();return;}
  if(!visible||!foreground||!current||!listened.current.has(current.id))return;
  const controller=new AbortController();optionalDownload.current=controller;
  // Only while paused in the Audio screen; never compete with Chat or a new play.
  const timer=setTimeout(()=>{void retainListenedAudio(current,owner,controller.signal);},2500);
  return()=>{clearTimeout(timer);controller.abort();if(optionalDownload.current===controller)optionalDownload.current=null;};
 },[visible,foreground,status.playing,current?.id,current?.audioUrl,owner]);
 useEffect(()=>{
  if(!status.playing||!current)return;
  if(current.id===lastRecorded.current.id&&Date.now()-lastRecorded.current.at<30000)return;
  lastRecorded.current={id:current.id,at:Date.now()};
  void logMemberActivity(token,'audio.play',current.id,'android');
 },[status.playing,current?.id,token]);

 const catalogGeneration=useRef(0);
 const loadedPlaylist=useRef<string|null>(null);
 const refresh=useCallback(async(force=false)=>{
  const generation=++catalogGeneration.current;
  const current=()=>catalogGeneration.current===generation;
  setLoading(true);
  try{
   const result=await nativeCatalogCache.loader<AudioTrack[]>(token,'audio')(
    ()=>getAudioTracks(token,false,force),()=>{},current);
   if(!current())return;
   const tracks=result.offline?result.data.filter(track=>!!retainedAudio(track,owner)):result.data;
   setTracks(tracks);setError(result.offline?'Sin conexión · '+(tracks.length?'audio guardado':'no hay audio guardado'):'');
  }catch(e){
   if(!current())return;
   if(e instanceof AudioApiError&&(e.status===401||e.status===403)){player.pause();setTracks([]);}
   setError(e instanceof Error?e.message:'El audio todavía no está disponible.');
  }finally{if(current())setLoading(false);}
 },[token,owner,player]);
 useEffect(()=>{
  void setAudioModeAsync({
   playsInSilentMode:true,shouldPlayInBackground:true,interruptionMode:'doNotMix'
  }).catch(()=>setError('Audio de fondo no disponible.'));
 },[]);
 // Load the catalog immediately in HOME; opening the lounge then uses a warm
 // native playlist rather than fetching R2 only after the first tap.
 useEffect(()=>{void refresh();},[refresh]);
 useEffect(()=>()=>{catalogGeneration.current++;clearAudioTracksCache(token);clearNativeAudio();},[token]);
 useEffect(()=>{
  const sources=tracks.map(track=>{
   const remote=privateAudioUrl(track.audioUrl);
   const source=retainedAudio(track,owner)||remote;
   return {id:track.id,source};
  });
  // Identical sources are a metadata refresh, not a playback restart.
  const signature=JSON.stringify(sources);
  if(loadedPlaylist.current===signature)return;
  const wasPlaying=player.playing;
  player.clear();
  for(const item of sources)if(item.source)player.add({uri:item.source});
  loadedPlaylist.current=signature;
  if(wasPlaying&&tracks.length)player.play();
 },[tracks,player,owner]);
 useEffect(()=>{
  if(!current)return;
  try{
   player.updateLockScreenMetadata({
    title:current.title,artist:current.artist,albumTitle:current.album,
    ...(privateAudioUrl(current.coverUrl)?{artworkUrl:privateAudioUrl(current.coverUrl)!}:{})
   });
  }catch{/* Metadata becomes available on initial Play. */}
 },[current?.id,current?.coverUrl,player]);
 const play=()=>{
  optionalDownload.current?.abort();
  if(!current)return;
  if(status.playing){player.pause();return;}
  try{
   player.setActiveForLockScreen(true,{
    title:current.title,artist:current.artist,albumTitle:current.album,
    ...(privateAudioUrl(current.coverUrl)?{artworkUrl:privateAudioUrl(current.coverUrl)!}:{})
   },{showPreviousTrack:true,showNextTrack:true,showSeekBackward:false,showSeekForward:false});
   player.play();
  }catch{setError('No se pudo iniciar la reproducción.');}
 };
 const step=(direction:number)=>{
  optionalDownload.current?.abort();
  if(!tracks.length)return;
  if(direction>0)player.next();else player.previous();
 };
 const select=(position:number)=>{
  optionalDownload.current?.abort();
  if(position===index){play();return;}
  if(position<0||position>=tracks.length)return;
  player.skipTo(position);player.play();
 };
 useEffect(()=>{
  registerNativeAudioHandlers({
   play,next:()=>step(1),previous:()=>step(-1),
   suspendForChat:()=>{optionalDownload.current?.abort();player.pause();try{player.setActiveForLockScreen(false);}catch{}},
   select,seek:time=>{observedPlayback.current.sample(token,current?.id||'',false,status.currentTime||0,Date.now(),(owner,id,observation)=>{void logMemberActivity(owner,'audio.listen',id,'android',observation);});void player.seekTo(time);},
   refresh:()=>{void refresh(true);}
  });
  return()=>registerNativeAudioHandlers(null);
 });
 useEffect(()=>{
  publishNativeAudio({
   tracks,index,playing:!!status.playing,loading,
   elapsed:status.currentTime||0,duration:status.duration||0,error
  });
 },[tracks,index,status.playing,status.currentTime,status.duration,loading,error]);
 return <Modal visible={visible} animationType="slide" presentationStyle="fullScreen"
  onRequestClose={onClose} statusBarTranslucent={false}>
  <StatusBar barStyle="light-content"/>
  <View style={styles.page}>
   <View style={styles.header}>
    <View><Text style={styles.brand}>HAVANA NICE</Text>
     <Text style={styles.subtitle}>ESPACIO DEL EQUIPO</Text></View>
    <Pressable accessibilityRole="button" accessibilityLabel="Cerrar reproductor"
     onPress={onClose} style={styles.close}><Text style={styles.closeLabel}>×</Text></Pressable>
   </View>
   <NativeAudioEditorialView/>
  </View>
 </Modal>;
}
const styles=StyleSheet.create({
 page:{flex:1,backgroundColor:'#f6eee4'},
 header:{backgroundColor:'#102d22',flexDirection:'row',justifyContent:'space-between',
  alignItems:'center',paddingHorizontal:20,paddingTop:17,paddingBottom:17},
 brand:{fontFamily:'serif',fontSize:19,fontWeight:'700',letterSpacing:2.7,color:'#e1cfac'},
 subtitle:{fontSize:10,letterSpacing:1.6,marginTop:8,color:'#e5ede5'},
 close:{height:40,width:40,borderRadius:20,backgroundColor:'#ffffff18',
  alignItems:'center',justifyContent:'center'},
 closeLabel:{fontSize:28,color:'#f5f1e8'}
});
