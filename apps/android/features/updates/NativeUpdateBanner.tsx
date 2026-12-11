import React,{useEffect,useRef,useState} from 'react';
import {AppState,Linking,Platform,Pressable,StyleSheet,Text,View} from 'react-native';
import appConfig from '../../app.json';
import {ANDROID_RELEASE_API,availableAndroidUpdate,type AndroidUpdate} from './android-update-policy';

const INSTALLED_CODE=appConfig.expo.android.versionCode;
const CHECK_INTERVAL_MS=60_000;
const REQUEST_TIMEOUT_MS=8_000;

// One check per app launch, then on returning to the foreground (throttled).
// The app remains usable without network, authorization or an update.
export default function NativeUpdateBanner({hidden=false,busy=false}:{hidden?:boolean;busy?:boolean}){
 const [update,setUpdate]=useState<AndroidUpdate|null>(null);
 const [error,setError]=useState(false);
 const opening=useRef(false);
 const [launching,setLaunching]=useState(false);
 useEffect(()=>{
  if(Platform.OS!=='android')return;
  let live=true,lastCheck=-Infinity;
  let pending:AbortController|null=null;
  const check=async()=>{
   if(!live||pending||Date.now()-lastCheck<CHECK_INTERVAL_MS)return;
   lastCheck=Date.now();
   const controller=new AbortController();pending=controller;
   const timer=setTimeout(()=>controller.abort(),REQUEST_TIMEOUT_MS);
   try{
    const response=await fetch(ANDROID_RELEASE_API,{signal:controller.signal,headers:{Accept:'application/vnd.github+json','Cache-Control':'no-cache'}});
    if(!response.ok)return;
    const release:unknown=await response.json();
    if(live&&!controller.signal.aborted)setUpdate(availableAndroidUpdate(release,INSTALLED_CODE));
   }catch{/* Offline or rate-limited: never block login, Chat or other modules. */}
   finally{clearTimeout(timer);if(pending===controller)pending=null;}
  };
  void check();
  const listener=AppState.addEventListener('change',state=>{if(state==='active')void check();});
  return()=>{live=false;listener.remove();pending?.abort();};
 },[]);
 const open=async()=>{
  if(!update||busy||opening.current)return;
  opening.current=true;setLaunching(true);setError(false);
  try{await Linking.openURL(update.url);}
  catch{setError(true);}
  finally{opening.current=false;setLaunching(false);}
 };
 if(Platform.OS!=='android'||hidden||!update)return null;
 return <View style={styles.banner} accessibilityLiveRegion="polite">
  <View style={styles.copy}>
   <Text style={styles.title}>Nueva actualización disponible</Text>
   <Text style={styles.detail}>{error?'No se pudo abrir. Intenta de nuevo.':busy?'Finaliza el envío antes de actualizar.':'HAVANA NICE V2 · '+update.version}</Text>
  </View>
  <Pressable accessibilityRole="button" accessibilityLabel="Actualizar HAVANA NICE V2"
   accessibilityState={{disabled:busy||launching}} disabled={busy||launching}
   onPress={()=>void open()} style={[styles.action,(busy||launching)&&styles.disabled]}>
   <Text style={styles.actionText}>{launching?'Abriendo…':'Actualizar'}</Text>
  </Pressable>
 </View>;
}
const styles=StyleSheet.create({
 banner:{flexShrink:0,flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:14,paddingVertical:10,backgroundColor:'#0D2A23',borderTopWidth:1,borderTopColor:'#C7B48C'},
 copy:{flex:1,minWidth:0},title:{fontSize:13,fontWeight:'700',color:'#F9F5EA'},
 detail:{fontSize:11,color:'#DCCDA8',marginTop:3},
 action:{minHeight:44,justifyContent:'center',paddingHorizontal:14,borderRadius:12,backgroundColor:'#DCCDA8'},
 actionText:{fontSize:13,fontWeight:'700',color:'#0D2A23'},disabled:{opacity:.55}
});
