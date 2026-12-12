import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('PWA distinguishes unsupported Android contexts from iOS Home Screen requirement',()=>{
 const hook=read('apps/pwa/src/features/notices/usePwaPush.ts');
 const ui=read('apps/pwa/src/features/notices/MemberNotices.tsx');
 assert.match(hook,/function isAppleMobile\(\)/);
 assert.match(hook,/display-mode: standalone/);
 assert.match(hook,/navigator\.maxTouchPoints>1/);
 assert.match(hook,/\(!isAppleMobile\(\)\|\|installedPwa\(\)\)/);
 assert.match(hook,/\/Android\/i\.test\(navigator\.userAgent\)/);
 assert.match(hook,/no ofrece permiso para notificaciones Web Push/);
 assert.match(hook,/Prueba en Chrome/);
 assert.doesNotMatch(hook,/APK nativa antigua todavía no incorpora FCM/);
 assert.match(hook,/pwaPushDiagnostics/);
 assert.match(hook,/registration\.pushManager\.getSubscription/);
 assert.doesNotMatch(hook,/['\"]PushManager['\"] in window&&/);
 assert.doesNotMatch(ui,/pwaPushUnavailableMessage\(|Probar aviso|hn-push-control|push\.(test|enable|disable)\(/);
 assert.doesNotMatch(ui,/Para recibir avisos en iPhone, añade HAVANA NICE a la pantalla de inicio/);
 assert.match(ui,/Marcar todas como leídas/);
 assert.doesNotMatch(ui,/avisos sin leer|Comunicados de Administración<\/h2>/);
 
 
 assert.doesNotMatch(ui,/>Actualizar PWA</);
 assert.doesNotMatch(ui,/updateInstalledPwa/);
 assert.match(ui,/Marcar todas como leídas/);
 const entry=read('apps/pwa/src/app/main.tsx');
 const worker=read('apps/pwa/public/sw.js');
 assert.match(entry,/updateViaCache:'none'/);
 assert.match(entry,/controllerchange/);
 assert.match(entry,/window\.location\.reload\(\)/);
 assert.match(worker,/havana-nice-v2-static-v5/);
 assert.match(worker,/caches\.delete/);
 assert.doesNotMatch(worker,/auth_token|localStorage\.clear\(/);
});

test('iPhone consent is presented on authorized entry, with one shared push owner and a direct user gesture',()=>{
 const shell=read('apps/pwa/src/features/chat/PwaChatSurface.tsx');
 const hook=read('apps/pwa/src/features/notices/usePwaPush.ts');
 const visual=read('apps/pwa/src/app/VisualApp.tsx');
 const ui=read('apps/pwa/src/features/notices/MemberNotices.tsx');
 assert.match(shell,/usePwaPush\(readerRoute\?undefined:session\?\.token\)/);
 assert.match(shell,/needsPushConsent=!!session&&!readerRoute&&!restoringAccess&&!pushDeferred&&push\.state==='ready'/);
 assert.match(shell,/onClick=\{\(\)=>\{setPushDeferred\(true\);void push\.enable\(\);\}\}/);
 assert.match(shell,/Ahora no/);
 assert.match(hook,/Notification\.permission==='granted'\?Promise\.resolve\('granted'\):Notification\.requestPermission\(\)/);
 assert.match(hook,/await bind\(token,restored\)/);
 assert.match(hook,/if\(currentToken\.current!==token\)return/);
 assert.match(visual,/<MemberNotices activity=\{activity\} scope="admin" token=\{token\}\/>/);
 assert.doesNotMatch(ui,/usePwaPush\(|push\.disable\(|>Desactivar</);
});
