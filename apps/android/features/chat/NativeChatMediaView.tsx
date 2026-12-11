// Media dispatcher only. Cached photos and on-demand native video remain separate.
import React,{useMemo} from 'react';
import {View,useWindowDimensions} from 'react-native';
import type {ChatMessage,ChatSession} from '@havana/shared';
import NativeChatPhoto from './NativeChatPhoto';
import NativeChatVideo from './NativeChatVideo';
import NativeChatVoiceMessage from './NativeChatVoiceMessage';
type Media=NonNullable<ChatMessage['media']>;

export default function NativeChatMediaView({
 media,session,compact=false,wide=false,onOpen,canRepair=false,
}:{media:Media;session:ChatSession;compact?:boolean;wide?:boolean;onOpen?:(assetId:string)=>void;canRepair?:boolean}){
 const {width:screenWidth,height:screenHeight}=useWindowDimensions();
 const width=useMemo(()=>Math.max(1,Math.min(250,Math.floor((screenWidth-36)*.64))),[screenWidth]);
 // Compact tiles take their geometry from the gallery cell, never screen width.
 return <View style={compact?{width:'100%',aspectRatio:wide?2:1}:{marginVertical:media.kind==='audio'?3:0,alignSelf:'flex-start',maxWidth:'100%'}}>
   {media.kind==='audio'?<NativeChatVoiceMessage media={media} session={session}/>:
    media.kind==='photo'?
     <NativeChatPhoto media={media} session={session} width={width}
       screenWidth={screenWidth} screenHeight={screenHeight} compact={compact} onOpen={onOpen}/>:
     <NativeChatVideo media={media} session={session} width={width} compact={compact} onOpen={onOpen} canRepair={canRepair}/>}
 </View>;
}
