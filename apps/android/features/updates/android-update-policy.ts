// A release is advertised only after its actual signed APK has been uploaded and verified.
export const ANDROID_RELEASE_API='https://api.github.com/repos/Abnernoa97/havana-nice-v2/releases/tags/v2-android-current';
export const ANDROID_APK_URL='https://github.com/Abnernoa97/havana-nice-v2/releases/download/v2-android-current/HAVANA-NICE-V2-LATEST.apk';
export type AndroidUpdate={version:string;versionCode:number;url:string;sha256:string;size:number};
const record=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
export function availableAndroidUpdate(release:unknown,installedCode:number):AndroidUpdate|null{
 if(!Number.isSafeInteger(installedCode)||installedCode<1||!record(release)||release.tag_name!=='v2-android-current'||release.draft!==false||release.prerelease!==false||!Array.isArray(release.assets))return null;
 const latest=release.assets.filter(a=>record(a)&&a.name==='HAVANA-NICE-V2-LATEST.apk');
 if(latest.length!==1)return null;
 const asset=latest[0];
 if(!record(asset)||asset.state!=='uploaded'||asset.browser_download_url!==ANDROID_APK_URL||typeof asset.digest!=='string'||!/^sha256:[a-f0-9]{64}$/i.test(asset.digest)||typeof asset.label!=='string')return null;
 if(typeof asset.size!=='number'||!Number.isSafeInteger(asset.size)||asset.size<1024||asset.size>512*1024*1024)return null;
 const match=/^HAVANA NICE V2 (\d+\.\d+\.\d+) \(code (\d+)\)$/.exec(asset.label);
 if(!match)return null;
 const versionCode=Number(match[2]);
 if(!Number.isSafeInteger(versionCode)||versionCode<=installedCode)return null;
 return {version:match[1]!,versionCode,url:ANDROID_APK_URL,sha256:asset.digest.slice(7).toLowerCase(),size:asset.size};
}
