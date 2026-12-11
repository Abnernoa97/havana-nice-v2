import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {availableAndroidUpdate,ANDROID_APK_URL} from '../apps/android/features/updates/android-update-policy.ts';
const release=()=>({tag_name:'v2-android-current',draft:false,prerelease:false,assets:[{name:'HAVANA-NICE-V2-LATEST.apk',state:'uploaded',label:'HAVANA NICE V2 0.0.44 (code 44)',digest:'sha256:'+'a'.repeat(64),browser_download_url:ANDROID_APK_URL}]});
test('Only a published, verified and newer Android APK is offered',()=>{
 assert.deepEqual(availableAndroidUpdate(release(),43),{version:'0.0.44',versionCode:44,url:ANDROID_APK_URL});
 assert.equal(availableAndroidUpdate(release(),44),null);
 assert.equal(availableAndroidUpdate(release(),45),null);
 assert.equal(availableAndroidUpdate(release(),NaN),null);
});
test('Draft, pre-release, malformed, unlabelled or unverified uploads never show an update',()=>{
 for(const patch of [{draft:true},{prerelease:true},{tag_name:'other'},{assets:[]}])assert.equal(availableAndroidUpdate({...release(),...patch},43),null);
 for(const patch of [{label:null},{label:'pending'},{state:'new'},{digest:null},{browser_download_url:'https://example.com/update.apk'},{name:'HAVANA-NICE-V2-PREVIOUS.apk'}]){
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
 assert.match(surface,/<NativeUpdateBanner hidden=\{restoringAccess\|\|keyboardOpen\} busy=\{mediaUploading\|\|mediaPicking\|\|voiceSending\}/);
 assert.match(banner,/INSTALLED_CODE=appConfig\.expo\.android\.versionCode/);
 assert.match(banner,/AppState\.addEventListener\('change'/);
 assert.match(banner,/Linking\.openURL\(update\.url\)/);
 assert.match(banner,/controller\.abort\(\)/);
 assert.ok(workflow.indexOf('Verify stable independent APK link')<workflow.indexOf('Advertise the verified Android release'));
 assert.match(workflow,/apk-signature-gate\.py/);
 assert.match(workflow,/-f label="\$LABEL"/);
});
