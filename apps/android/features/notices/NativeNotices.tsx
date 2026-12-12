import React from 'react';
import {Linking,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import type {NativePushControl} from './useNativePush';
import type {NativeNoticeActivity} from './useNativeUnreadNotices';
import {memberNoticeMessage,memberNoticeSection,type MemberNoticeScope} from '@havana/shared';

// Presentation only: the same authorized inbox drives the bottom badge.
export default function NativeNotices({activity,scope}:{activity:NativeNoticeActivity;scope:MemberNoticeScope;push:NativePushControl}){
 const {inbox,loading,error,marking,refresh,mark}=activity;
 const section=memberNoticeSection(inbox,scope),admin=scope==='admin';
 return <View style={s.root}>
  <View style={s.head}>
   <View><Text style={s.title}>{admin?'Comunicados de Administración':'Tu actividad'}</Text>
    <Text style={s.subtitle}>{section.unread} nuevas</Text></View>
   <Pressable accessibilityRole="button" onPress={()=>void refresh(true)}
    style={s.refresh}><Text style={s.link}>Actualizar</Text></Pressable>
  </View>
  {inbox.sections&&section.unread>0&&<Pressable accessibilityRole="button"
   style={s.readAll} disabled={marking} onPress={()=>void mark(undefined,scope)}>
   <Text style={s.readAllLabel}>Marcar todas como leídas</Text>
  </Pressable>}
  {!!error&&<Text style={s.error}>{error}</Text>}
  {loading?<Text style={s.empty}>Cargando actividad…</Text>:
   !section.items.length?<Text style={s.empty}>
    {admin?'Aquí aparecerán los comunicados de Administración.':'Aquí aparecerán las novedades, reacciones y comentarios.'}
   </Text>:<ScrollView style={s.list} nestedScrollEnabled>
    {section.items.map(item=><View key={item.id} style={[s.card,!item.readAt&&s.unread]}>
     <Text style={s.dot}>{item.readAt?'':'•'}</Text>
     <View style={s.copy}>
      <Text style={s.name}>{memberNoticeMessage(item)}</Text>
      {!!item.preview&&<Text style={s.preview}>{item.preview}</Text>}
      {item.kind==='admin.announcement'&&item.targetId.startsWith('https://')&&
       <Pressable accessibilityRole="link" onPress={()=>{void Linking.openURL(item.targetId).catch(()=>{});}}>
        <Text style={s.link}>Abrir enlace</Text>
       </Pressable>}
      <Text style={s.time}>{new Date(item.createdAt).toLocaleString('es-MX')}</Text>
     </View>
     {!item.readAt&&<Pressable accessibilityRole="button"
      accessibilityLabel={'Marcar leída la notificación de '+item.name}
      disabled={marking} onPress={()=>void mark(item.id)} style={s.mark}>
      <Text style={s.markLabel}>Leída</Text>
     </Pressable>}
    </View>)}
   </ScrollView>}
 </View>;
}
const s=StyleSheet.create({
 root:{flex:1,gap:12,paddingBottom:12},
 head:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
 title:{fontSize:22,fontWeight:'700',color:'#193b30'},
 subtitle:{fontSize:12,marginTop:4,color:'#617268'},
 refresh:{padding:11},link:{color:'#21513c',fontWeight:'700',fontSize:12},
 readAll:{alignSelf:'flex-start',padding:11,backgroundColor:'#edf3e9',borderRadius:12},
 readAllLabel:{fontSize:12,fontWeight:'700',color:'#28543a'},
 list:{flex:1},
 card:{flexDirection:'row',alignItems:'center',gap:8,backgroundColor:'#fff',
  borderColor:'#e1e3d9',borderWidth:1,borderRadius:14,padding:12,marginBottom:9},
 unread:{backgroundColor:'#f2f7ed',borderColor:'#c3d8c4'},
 dot:{width:10,color:'#26573c',fontSize:16},
 copy:{flex:1,gap:5},
 name:{fontSize:13,fontWeight:'700',color:'#193b30'},
 preview:{fontSize:12,lineHeight:18,color:'#53665b'},
 time:{fontSize:10,color:'#869186'},
 mark:{padding:9,backgroundColor:'#dbeadc',borderRadius:9},
 markLabel:{fontSize:11,fontWeight:'700',color:'#1f4c37'},
 error:{fontSize:12,color:'#9c463d'},
 empty:{fontSize:13,color:'#657067',lineHeight:20,padding:20}
});
