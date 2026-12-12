import React,{useEffect,useMemo,useState} from 'react';
import {Image,type ImageProps} from 'react-native';
import {canRetainJpeg,retainedJpeg,fetchRetainedJpeg,discardRetainedJpeg,type RetainedJpeg} from '../../storage/memberJpegCache';
type Props=Omit<ImageProps,'source'>&{photo:RetainedJpeg};
// Only known small JPEGs use a single native file download on a cold miss.
// No blocking queue; old servers, storage pressure, or errors fall back to Image.
export default React.memo(function NativeRetainedImage({photo,onError,...props}:Props){
 const identity=photo.owner+'|'+photo.kind+'|'+photo.version+'|'+photo.size;
 const eligible=useMemo(()=>canRetainJpeg(photo),[identity,photo.url]);
 const immediate=useMemo(()=>eligible?retainedJpeg(photo):null,[identity,eligible]);
 const [result,setResult]=useState<{identity:string;uri:string|null}|null>(null);
 const [failed,setFailed]=useState<string|null>(null);
 const local=failed===identity?null:result?.identity===identity?result.uri:immediate;
 const resolved=failed===identity||!eligible||!!local||result?.identity===identity;
 useEffect(()=>{
  if(!eligible||immediate||failed===identity||result?.identity===identity)return;
  let alive=true;
  // A bounded escape hatch protects the normal visible-image path on slow storage/network.
  const timer=setTimeout(()=>{if(alive)setResult({identity,uri:null});},1500);
  void fetchRetainedJpeg(photo).then(uri=>{clearTimeout(timer);if(alive)setResult(old=>old?.identity===identity?old:{identity,uri});});
  return()=>{alive=false;clearTimeout(timer);};
 },[identity,eligible,immediate,photo.url,failed,result?.identity]);
 if(!resolved)return null;
 return <Image {...props} source={{uri:local||photo.url,cache:'force-cache'}}
  onError={event=>{if(local){discardRetainedJpeg(photo);setFailed(identity);}else onError?.(event);}}/>;
});
