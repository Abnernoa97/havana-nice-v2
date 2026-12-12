import * as cachePolicy from '../packages/shared/src/cache-policy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('iPhone and Android share the same member profile contract, no new identity',()=>{
 const contract=read('packages/shared/src/member-profile.ts');
 const server=read('cloudflare/src/modules/profile/profile.js');
 const pwa=read('apps/pwa/src/features/profile/usePwaMemberProfiles.ts');
 const native=read('apps/android/features/profile/useNativeMemberProfile.ts');
 const shell=read('apps/pwa/src/app/VisualApp.tsx');
 const android=read('apps/android/app/NativeMemberHome.tsx');
 assert.match(contract,/\/api\/profile\/team/);
 assert.match(contract,/resolvePrivatePhotoUrl\(profile\.photoUrl,base\)/);
 assert.match(contract,/url\.origin!==new URL\(base\)\.origin/);
 assert.match(server,/new URL\(grants\[i\]\.url,workerOrigin\)\.toString\(\)/);
 assert.match(contract,/\/api\/profile\/me\/photo/);
 assert.match(server,/verifySession\(env,token\)/);
 assert.match(server,/member_profiles/);
 assert.match(server,/member_profile_grants/);
 assert.match(server,/notifyFamilyClients/);
 assert.match(pwa,/getTeamProfiles\(token\)/);
 assert.match(pwa,/uploadMyProfilePhoto\(token,result\)/);
 assert.match(native,/getTeamProfiles\(token\)/);
 assert.match(native,/\/api\/profile\/me\/photo/);
 assert.match(shell,/profile\.phase==='missing'/);
 assert.match(android,/mustAdd=profile\.phase==='missing'/);
 for(const file of [contract,pwa,native,android])
  assert.doesNotMatch(file,/startNamedChatSession|restoreNamedChatSession|\/api\/chat\/session/);
});
test('Notifications remain bottom, Audio opens from Repertorio, and the top holds profile only',()=>{
 const shared=read('packages/shared/src/memberModules.ts');
 const pwa=read('apps/pwa/src/app/VisualApp.tsx');
 const native=read('apps/android/app/NativeMemberHome.tsx');
 assert.match(shared,/id:'notices',label:'Notificaciones'/);
 assert.doesNotMatch(shared,/id:'settings'/);
 assert.match(pwa,/\['home','chat','calendar','repertoire','family','notices'\]/);
 assert.doesNotMatch(pwa,/hn-header-notices/);
 assert.match(pwa,/onClick=\{\(\)=>navigate\('audio'\)\}/);
 assert.match(native,/\['home','chat','calendar','repertoire','family','notices'\]/);
 assert.doesNotMatch(native,/noticesShortcut/);
 assert.match(native,/onPress=\{\(\)=>onNavigate\('audio'\)\}/);
 assert.match(read('apps/pwa/src/features/profile/MemberProfilePanel.tsx'),/Mi actividad/);
 assert.match(native,/Mi actividad/);
 assert.match(native,/scope="activity"/);
 assert.match(native,/scope="admin"/);
 const avatar=read('apps/pwa/src/features/profile/PrivateProfileAvatar.tsx');
 assert.match(avatar,/onError=/);
 assert.match(avatar,/setFailedUrl\(photoUrl\)/);
 assert.match(pwa,/retryPhoto/);
 assert.match(read('apps/pwa/src/features/home/TeamStoriesStrip.tsx'),/PrivateProfileAvatar/);
});

test('Android accepts decodable images and converts them to the unchanged private JPEG avatar contract',()=>{
 const native=read('apps/android/features/profile/useNativeMemberProfile.ts');
 assert.match(native,/mediaTypes:\['images'\]/);
 assert.doesNotMatch(native,/asset\.mimeType|Elige una fotografía JPG/);
 assert.match(native,/ImageManipulator\.manipulateAsync\(asset\.uri,actions,\{compress:\.84,format:ImageManipulator\.SaveFormat\.JPEG\}/);
 assert.match(native,/resize:\{width:512,height:512\}/);
 assert.match(native,/const result=await ImagePicker\.launchImageLibraryAsync/);
 assert.match(native,/normalized=await ImageManipulator\.manipulateAsync/);
 assert.match(native,/new File\(normalized\.uri\)/);
 assert.match(native,/file\.size>1_500_000/);
 assert.match(native,/'Content-Type':'image\/jpeg'/);
 assert.match(native,/if\(prepared\?\.exists\)prepared\.delete\(\)/);
 assert.doesNotMatch(native,/original\.delete\(/);
});

test('Versioned native photos are bounded, scoped and optional; original upload remains untouched',()=>{
 const cache=read('apps/android/storage/memberJpegCache.ts'),ui=read('apps/android/features/shared/NativeRetainedImage.tsx');
 assert.match(cache,/const \{max:MAX_ITEM,budget:MAX_DISK,items:MAX_FILES,age:MAX_AGE\}=NATIVE_CACHE_POLICY\.memberJpeg/);
 assert.deepEqual(cachePolicy.NATIVE_CACHE_POLICY.memberJpeg,{max:1_500_000,budget:64*1024*1024,items:80,age:48*60*60*1000});
 assert.match(cache,/jobs\.size>=2/);
 assert.match(cache,/if\(!hasExactCacheFile\(result,p\.size\)\)return null/);
 assert.match(cache,/if\(!hasJpegBoundaryMarkers\(bytes\)\)return null/);
 assert.match(cache,/remote\.origin!==base\.origin/);
 assert.match(cache,/p\.owner\.replace\(':','_'\)/);
 assert.match(ui,/local\|\|photo\.url/);
 assert.match(ui,/discardRetainedJpeg\(photo\)/);
 assert.match(read('apps/android/app/NativeMemberHome.tsx'),/version:profile\.own\?\.photoVersion,size:profile\.own\?\.photoSizeBytes/);
 assert.match(read('apps/android/features/stories/NativeStories.tsx'),/profileSize=\{person\.photoSizeBytes\}/);
 assert.match(read('apps/android/features/family/NativeFamily.tsx'),/coverMimeType==='image\/jpeg'\?<NativeRetainedImage/);
});
