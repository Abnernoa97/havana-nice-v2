import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Android FCM is part of the SINGLE native shell, not a new login or Chat socket',()=>{
 const hook=read('apps/android/features/notices/useNativePush.ts');
 const shell=read('apps/android/features/chat/NativeChatSurface.tsx');
 const home=read('apps/android/app/NativeMemberHome.tsx');
 const notices=read('apps/android/features/notices/NativeNotices.tsx');
 assert.match(shell,/useNativePush\(session\?\.token\?\?null,navigateTo,\(\)=>setUpdateRevision/);
 assert.match(shell,/onNavigate=\{navigateTo\} push=\{push\}/);
 assert.match(home,/active==='notices'\?<NativeNotices/);
 assert.doesNotMatch(notices,/push\.(enable|test|openSettings|disable)\(|Probar aviso|Ajustes de Android|Avisos con la pantalla bloqueada/);
 assert.doesNotMatch(notices,/Desactivar avisos|push\.disable\(\)/);
 
 assert.match(hook,/Notifications\.getDevicePushTokenAsync\(\)/);
 assert.match(hook,/liveSession\.current!==currentToken/);
 assert.match(hook,/revokeFcm\(prior\.session,prior\.device\)/);
 assert.match(hook,/if\(liveSession\.current!==currentToken\|\|optedOut\.current\)/);
 assert.match(hook,/Notifications\.addPushTokenListener/);
 assert.match(hook,/Notifications\.addNotificationResponseReceivedListener/);
 assert.match(hook,/Notifications\.getLastNotificationResponseAsync/);
 assert.match(hook,/Notifications\.setNotificationChannelAsync/);
 assert.match(hook,/Notifications\.requestPermissionsAsync\(\)/);
 assert.match(hook,/Storage\.setItem\(PUSH_DISABLED_KEY,'1'\)/);
 assert.match(hook,/Storage\.getItem\(PUSH_DISABLED_KEY\)/);
 assert.match(hook,/requestPush\(token,'POST','\/api\/push\/test'\)/);
 
 assert.match(hook,/Notifications\.getPermissionsAsync\(\)/);
 assert.match(hook,/Authorization:'Bearer '\+token/);
 assert.match(hook,/platform:'android-fcm'/);
 assert.doesNotMatch(hook,/getExpoPushTokenAsync|AsyncStorage|WebSocket|createChatSession/);
});
test('Native config points to the existing Firebase project and never builds prematurely',()=>{
 const packageJson=JSON.parse(read('apps/android/package.json'));
 const config=JSON.parse(read('apps/android/app.json')).expo;
 const batch=JSON.parse(read('releases/android-batch.json'));
 assert.equal(packageJson.dependencies['expo-notifications'],'58.1.6');
 assert.equal(config.android.googleServicesFile,'./google-services.json');
 assert.ok(config.plugins.some(entry=>Array.isArray(entry)&&
  entry[0]==='expo-notifications'&&entry[1]?.defaultChannel==='havana-team-activity'));
 assert.equal(config.version,batch.version);
 assert.equal(config.android.versionCode,batch.versionCode);
 assert.ok(config.android.versionCode>=29);
});
test('Worker provider channel matches the Android channel and iPhone uses standard push',()=>{
 const sender=read('cloudflare/src/modules/notices/push-delivery.js');
 const native=read('apps/android/features/notices/useNativePush.ts');
 const sw=read('apps/pwa/public/sw.js');
 assert.match(sender,/channel_id:'havana-team-activity'/);
 assert.match(native,/HAVANA_PUSH_CHANNEL='havana-team-activity'/);
 assert.match(sender,/fcm\.googleapis\.com\/v1\/projects/);
 assert.match(sender,/Content-Encoding':'aes128gcm/);
 assert.match(sw,/registration\.showNotification/);
 assert.match(sw,/notificationclick/);
});


test('FCM token callbacks never request a new token and repeated events do not register repeatedly',()=>{
 const hook=read('apps/android/features/notices/useNativePush.ts');
 const listener=hook.slice(hook.indexOf('const renewed=Notifications.addPushTokenListener'),hook.indexOf('const onResponse='));
 assert.match(listener,/sync\(token,next.data\)/);
 assert.match(listener,/registered.current\?\.device!==next.data/);
 assert.doesNotMatch(listener,/getDevicePushTokenAsync|sync\(token\)/);
 assert.match(hook,/pendingSync.current.get\(key\);if\(pending\)return pending/);
 assert.match(hook,/syncTail.current.catch\(\(\)=>\{\}\).then/);
 assert.match(hook,/suppliedCredential\?\?\(await Notifications.getDevicePushTokenAsync\(\)\).data/);
 assert.match(hook,/known.device===credential&&Date.now\(\)-lastBoundAt.current<REGISTRATION_REFRESH_MS/);
 assert.match(hook,/Date.now\(\)-attempt.at<REGISTRATION_RETRY_MS/);
 assert.match(hook,/optedOut.current=true;[\s\S]*?await syncTail.current.catch/);
});

test('First authorized Android access asks once for OS push permission and preserves explicit denial',()=>{
 const hook=read('apps/android/features/notices/useNativePush.ts');
 const init=hook.slice(hook.indexOf('let active=true;'),hook.indexOf('const renewed='));
 assert.match(init,/if\(optedOut\.current\)\{setState\('ready'\);return;\}/);
 assert.match(init,/await ensureChannel\(\)/);
 assert.match(init,/!permissions\.granted&&permissions\.canAskAgain!==false/);
 assert.match(init,/await Storage\.getItem\(PUSH_PROMPTED_KEY\)/);
 assert.match(init,/await Storage\.setItem\(PUSH_PROMPTED_KEY,'1'\)/);
 assert.match(init,/permissions=await Notifications\.requestPermissionsAsync\(\)/);
 assert.match(init,/if\(!active\|\|liveSession\.current!==token\)return;/);
 assert.match(init,/if\(!permissions\.granted\)\{/);
 assert.match(init,/await sync\(token\)/);
 assert.match(hook,/status!=='active'\|\|optedOut\.current\|\|permissionPromptPending\.current/);
});

test('The existing monogram is embedded as a white transparent 96px native notification resource, not the launcher logo',()=>{
 const config=JSON.parse(read('apps/android/app.json')).expo;
 const plugin=config.plugins.find(entry=>Array.isArray(entry)&&entry[0]==='expo-notifications');
 assert.equal(plugin[1].icon,'../pwa/public/icons/havana-nice-notification.png');
 assert.equal(config.android.icon,'../pwa/public/icons/havana-nice-512.png');
 const png=readFileSync(new URL('../apps/pwa/public/icons/havana-nice-notification.png',import.meta.url));
 assert.equal(png.readUInt32BE(16),96);assert.equal(png.readUInt32BE(20),96);
 assert.equal(png[24],8);assert.equal(png[25],6);
 const chunks=[];
 for(let pos=8;pos<png.length;){const n=png.readUInt32BE(pos);if(png.toString('ascii',pos+4,pos+8)==='IDAT')chunks.push(png.subarray(pos+8,pos+8+n));pos+=12+n;}
 const bytes=inflateSync(Buffer.concat(chunks));assert.equal(bytes.length,96*(1+96*4));
 let visible=0,clear=0;
 for(let y=0;y<96;y++){
  assert.equal(bytes[y*385],0);
  for(let x=0;x<96;x++){
   const i=y*385+1+4*x;
   assert.deepEqual([...bytes.subarray(i,i+3)],[255,255,255]);
   if(bytes[i+3]===255)visible++;if(bytes[i+3]===0)clear++;
  }
 }
 assert.ok(visible>500&&clear>4000);
 const sw=read('apps/pwa/public/sw.js');
 assert.match(sw,/icon:'\/icons\/havana-nice-192.png'/);
 assert.doesNotMatch(sw,/havana-nice-notification\.png/);
});

test('H: adaptive launcher uses original artwork fitted within the circular safe zone, with unchanged iPhone and notification assets',()=>{
 const cfg=JSON.parse(read('apps/android/app.json')).expo;
 assert.equal(cfg.android.adaptiveIcon.foregroundImage,'../pwa/public/icons/havana-nice-android-adaptive.png');
 assert.equal(cfg.android.icon,'../pwa/public/icons/havana-nice-512.png');
 assert.equal(cfg.icon,'../pwa/public/icons/havana-nice-512.png');
 const png=readFileSync(new URL('../apps/pwa/public/icons/havana-nice-android-adaptive.png',import.meta.url));
 const size=432;
 assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);assert.equal(png[24],8);assert.equal(png[25],2);
 const chunks=[];for(let pos=8;pos<png.length;){const n=png.readUInt32BE(pos);if(png.toString('ascii',pos+4,pos+8)==='IDAT')chunks.push(png.subarray(pos+8,pos+8+n));pos+=12+n;}
 const bytes=inflateSync(Buffer.concat(chunks));const stride=1+size*3;
 assert.equal(bytes.length,size*stride);
 let gold=0,maxRadius=0;
 for(let y=0;y<size;y++){assert.equal(bytes[y*stride],0);for(let x=0;x<size;x++){
  const i=y*stride+1+x*3,R=bytes[i],B=bytes[i+2];
  if(R>100&&R>B+45){gold++;maxRadius=Math.max(maxRadius,Math.hypot(x+.5-size/2,y+.5-size/2));}
 }}
 assert.ok(gold>1000);assert.ok(maxRadius<=size*33/108);
 assert.doesNotMatch(read('apps/pwa/public/sw.js'),/havana-nice-android-adaptive/);
 const chat=read('apps/android/features/chat/NativeChatSurface.tsx');
 assert.match(chat,/accessibilityLabel="Entrar a HAVANA NICE" accessibilityState/);
 assert.match(chat,/accessibilityLabel="Cancelar respuesta"/);
});
