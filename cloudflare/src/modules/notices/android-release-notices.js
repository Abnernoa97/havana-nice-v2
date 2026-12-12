// Only the existing signed-release publication contract can announce an APK.
const REPO='https://api.github.com/repos/Abnernoa97/havana-nice-v2';
const APK_URL='https://github.com/Abnernoa97/havana-nice-v2/releases/download/v2-android-current/HAVANA-NICE-V2-LATEST.apk';
const WINDOW=24*60*60*1000;
export function recentVerifiedAndroidRelease(release,now=Date.now()){
 if(!release||release.tag_name!=='v2-android-current'||release.draft!==false||release.prerelease!==false||!Array.isArray(release.assets))return null;
 const candidates=release.assets.filter(a=>a?.name==='HAVANA-NICE-V2-LATEST.apk');
 if(candidates.length!==1)return null;
 const asset=candidates[0],label=/^HAVANA NICE V2 (\d+\.\d+\.\d+) \(code (\d+)\)$/.exec(asset.label||'');
 const updated=Date.parse(asset.updated_at||'');
 if(!label||asset.state!=='uploaded'||asset.browser_download_url!==APK_URL||!/^sha256:[a-f0-9]{64}$/i.test(asset.digest||'')||
  !Number.isSafeInteger(asset.size)||asset.size<1024||asset.size>512*1024*1024||
  !Number.isFinite(updated)||updated>now||now-updated>=WINDOW)return null;
 const code=Number(label[2]);if(!Number.isSafeInteger(code)||code<50||code>2147483647)return null;
 return {version:label[1],code};
}
export async function queueVerifiedAndroidRelease(env,fetchFn=fetch,now=Date.now()){
 try{
  if(!env.FCM_SERVICE_ACCOUNT_JSON)return 0;
  const response=await fetchFn(REPO+'/releases/tags/v2-android-current',{headers:{Accept:'application/vnd.github+json','User-Agent':'HAVANA-NICE-V2-release-monitor'},signal:AbortSignal.timeout(8000)});
  if(!response.ok)return 0;
  const release=recentVerifiedAndroidRelease(await response.json(),now);if(!release)return 0;
  // Existing outbox unique key deduplicates per version/device. The 24h
  // publication window is shorter than its existing 7-day retention.
  const result=await env.DB.prepare(
   'INSERT OR IGNORE INTO member_push_outbox(id,notice_id,device_id,recipient_id,kind,target_id,title,body,created_at,next_attempt_at) '+
   "SELECT lower(hex(randomblob(16))),?,d.id,d.actor_id,'app.update',?, ?, ?, ?, ? "+
   'FROM member_push_devices d JOIN chat_members m ON m.actor_id=d.actor_id AND m.active=1 '+
   'JOIN chat_sessions s ON s.actor_id=d.actor_id AND s.token_hash=d.session_hash AND s.expires_at>? '+
   'JOIN chat_single_device_owners o ON o.actor_id=d.actor_id AND o.token_hash=d.session_hash '+
   "WHERE d.platform='android-fcm' AND d.revoked_at IS NULL AND (d.android_version_code IS NULL OR d.android_version_code<?)"
  ).bind('android-release:'+release.code,String(release.code),'HAVANA NICE · Actualización',
   'Versión '+release.version+' disponible. Abre HAVANA NICE para actualizar.',now,now,now,release.code).run();
  return Number(result.meta?.changes||0);
 }catch{return 0;}
}
