import React from 'react';
import {Platform,View,type ViewProps} from 'react-native';
import {requireNativeViewManager} from 'expo-modules-core';

// Only the inline Family reader needs native parent/child gesture arbitration.
const AndroidGesture=Platform.OS==='android'
 ?requireNativeViewManager<ViewProps>('HavanaBookGesture'):View;
export default function FamilyBookGesture({children,...props}:ViewProps){
 return <AndroidGesture {...props}>{children}</AndroidGesture>;
}
