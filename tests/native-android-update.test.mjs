import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {availableAndroidUpdate,ANDROID_APK_URL} from '../apps/android/features/updates/android-update-policy.ts';
const release=()=>({tag_name:'v2-android-current',draft:false,prerelease:false,assets:[{name:'HAVANA-NICE-V2-LATEST.apk',state:'uploaded',size:12345678,label:'HAVANA NICE V2 0.0.44 (code 44)',digest:'sha256:'+'a'.repeat(64),browser_download_url:ANDROID_APK_URL}]});
test('Only a published, verified and newer Android APK is offered',()=>{
 assert.deepEqual(availableAndroidUpdate(release(),43),{version:'0.0.44',versionCode:44,url:ANDROID_APK_URL,sha256:'a'.repeat(64),size:12345678});
 assert.equal(availableAndroidUpdate(release(),44),null);
 assert.equal(availableAndroidUpdate(release(),45),null);
 assert.equal(availableAndroidUpdate(release(),NaN),null);
});
test('Draft, pre-release, malformed, unlabelled or unverified uploads never show an update',()=>{
 for(const patch of [{draft:true},{prerelease:true},{tag_name:'other'},{assets:[]}])assert.equal(availableAndroidUpdate({...release(),...patch},43),null);
 for(const patch of [{label:null},{label:'pending'},{state:'new'},{digest:null},{size:0},{size:9999999999},{size:null},{browser_download_url:'https://example.com/update.apk'},{name:'HAVANA-NICE-V2-PREVIOUS.apk'}]){
  const r=release();Object.assign(r.assets[0],patch);assert.equal(availableAndroidUpdate(r,43),null);
 }
 const duplicate=release();duplicate.assets.push({...duplicate.assets[0]});assert.equal(availableAndroidUpdate(duplicate,43),null);
 assert.equal(availableAndroidUpdate(null,43),null);
});
test('One nonblocking Android banner is mounted below the app without affecting iPhone or signing',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const surface=read('apps/android/features/chat/NativeChatSurface.tsx');
 const banner=read('apps/android/features/updates/NativeUpdateBanner.tsx');
 const workflow=read('.github/workflows/v2-android-apk.yml');
 assert.equal((surface.match(/<NativeUpdateBanner\b/g)||[]).length,1);
 assert.match(surface,/<NativeUpdateBanner hidden=\{restoringAccess\|\|keyboardOpen\} busy=\{mediaUploading\|\|mediaPicking\|\|voiceSending\} revision=\{updateRevision\}/);
 assert.match(banner,/INSTALLED_CODE=appConfig\.expo\.android\.versionCode/);
 assert.match(banner,/AppState\.addEventListener\('change'/);
 assert.doesNotMatch(banner,/Linking|openURL/);
 assert.match(banner,/installer\.download\(update\.sha256,update\.size,update\.versionCode\)/);
 assert.match(banner,/installer\.install\(update\.sha256,update\.size,update\.versionCode\)/);
 assert.match(banner,/if\(busy\)installer\?\.cancel\(\)/);
 assert.match(banner,/else if\(!busyRef\.current\)/);
 const module=read('apps/android/modules/havana-app-update/android/src/main/java/expo/modules/havanaupdate/HavanaAppUpdateModule.kt');
 assert.match(module,/MessageDigest\.getInstance\("SHA-256"\)/);
 assert.match(module,/archive\.packageName == context\.packageName/);
 assert.match(module,/signers\(archive\) == signers\(installed\)/);
 assert.match(module,/archive\.longVersionCode == versionCode\.toLong\(\)/);
 assert.match(module,/canRequestPackageInstalls\(\)/);
 assert.match(module,/FileProvider\.getUriForFile/);
 assert.match(module,/FLAG_GRANT_READ_URI_PERMISSION/);
 assert.match(module,/https:\/\/github\.com\/Abnernoa97\/havana-nice-v2\/releases\/download\/v2-android-current\/HAVANA-NICE-V2-LATEST\.apk/);
 assert.match(module,/connection\.instanceFollowRedirects = false/);
 const manifest=read('apps/android/modules/havana-app-update/android/src/main/AndroidManifest.xml');
 assert.match(manifest,/REQUEST_INSTALL_PACKAGES/);
 assert.match(manifest,/android:exported="false"/);
 assert.match(manifest,/android:grantUriPermissions="true"/);
 assert.match(workflow,/HavanaAppUpdateModule/);
 assert.match(workflow,/android\.permission\.REQUEST_INSTALL_PACKAGES/);
 assert.match(workflow,/HavanaUpdateProvider/);
 assert.match(banner,/controller\.abort\(\)/);
 assert.ok(workflow.indexOf('Verify stable independent APK link')<workflow.indexOf('Advertise the verified Android release'));
 assert.match(workflow,/apk-signature-gate\.py/);
 assert.match(workflow,/-f label="\$LABEL"/);
});

test('DEF: newer update notices use the verified installer, never automatic installation',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const push=read('apps/android/features/notices/useNativePush.ts'),banner=read('apps/android/features/updates/NativeUpdateBanner.tsx');
 assert.match(push,/versionCode:appConfig.expo.android.versionCode/);
 assert.match(push,/if\(data\?\.kind==='app.update'\)/);
 assert.match(push,/code>appConfig.expo.android.versionCode/);
 assert.match(push,/navigate.current\('home'\);update.current\?\.\(\)/);
 assert.match(banner,/\},\[revision\]\)/);
 assert.match(banner,/if\(!update\|\|busy\|\|opening.current\)return/);
});
