import React,{useEffect,useRef,useState} from 'react';
import {AppState,Platform,Pressable,StyleSheet,Text,View} from 'react-native';
import {requireOptionalNativeModule} from 'expo';
import appConfig from '../../app.json';
import {ANDROID_RELEASE_API,availableAndroidUpdate,type AndroidUpdate} from './android-update-policy';

const INSTALLED_CODE=appConfig.expo.android.versionCode;
const CHECK_INTERVAL_MS=60_000;
const REQUEST_TIMEOUT_MS=8_000;
type Installer={download:(sha256:string,size:number,versionCode:number)=>Promise<void>;install:(sha256:string,size:number,versionCode:number)=>Promise<'permission'|'installer'>;progress:()=>number;cancel:()=>void};
const installer=Platform.OS==='android'?requireOptionalNativeModule<Installer>('HavanaAppUpdate'):null;

// One check per app launch, then on returning to the foreground (throttled).
// The app remains usable without network, authorization or an update.
export default function NativeUpdateBanner({hidden=false,busy=false,revision=0}:{hidden?:boolean;busy?:boolean;revision?:number}){
 const [update,setUpdate]=useState<AndroidUpdate|null>(null);
 const [error,setError]=useState('');
 const [ready,setReady]=useState<string|null>(null);
 const [progress,setProgress]=useState(0);
 const busyRef=useRef(busy);busyRef.current=busy;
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
 },[revision]);
 useEffect(()=>{
  if(busy)installer?.cancel();
 },[busy]);
 useEffect(()=>()=>installer?.cancel(),[]);
 useEffect(()=>{
  if(!launching||!installer)return;
  const timer=setInterval(()=>setProgress(installer.progress()),300);
  return()=>clearInterval(timer);
 },[launching]);
 const open=async()=>{
  if(!update||busy||opening.current)return;
  if(!installer){setError('Esta versión no incluye el instalador interno.');return;}
  opening.current=true;setLaunching(true);setError('');setProgress(0);
  try{
   if(ready!==update.sha256){
    await installer.download(update.sha256,update.size,update.versionCode);
    setReady(update.sha256);
   }else if(!busyRef.current){
    const result=await installer.install(update.sha256,update.size,update.versionCode);
    if(result==='permission')setError('Autoriza la instalación desde HAVANA NICE y vuelve a pulsar Instalar.');
   }
  }catch{setReady(null);setError(busyRef.current?'Envío en curso. Actualiza después.':'No se pudo completar la actualización. Intenta de nuevo.');}
  finally{opening.current=false;setLaunching(false);}
 };
 if(Platform.OS!=='android'||hidden||!update)return null;
 return <View style={styles.banner} accessibilityLiveRegion="polite">
  <View style={styles.copy}>
   <Text style={styles.title}>Nueva actualización disponible</Text>
   <Text style={styles.detail}>{busy?'Finaliza el envío antes de actualizar.':error|| (launching?('Verificando o descargando · '+progress+'%'):ready===update.sha256?'Actualización verificada y lista para instalar.':'HAVANA NICE V2 · '+update.version)}</Text>
  </View>
  <Pressable accessibilityRole="button" accessibilityLabel="Actualizar HAVANA NICE V2"
   accessibilityState={{disabled:busy||launching}} disabled={busy||launching}
   onPress={()=>void open()} style={[styles.action,(busy||launching)&&styles.disabled]}>
   <Text style={styles.actionText}>{launching?'Preparando…':ready===update.sha256?'Instalar':'Actualizar'}</Text>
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
