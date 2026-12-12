import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// Only version metadata, the explicit marker and documentation may differ
// from a successful audited source tree. Never allow a different build script,
// dependency, native setting, test, migration, or runtime file through.
const permitted=path=>path==='apps/android/app.json'||path==='releases/android-batch.json'||path.startsWith('docs/');
function withoutVersion(raw){
 const config=JSON.parse(raw);
 assert.ok(config.expo?.android,'Missing Expo Android configuration');
 delete config.expo.version;
 delete config.expo.android.versionCode;
 return config;
}
export function verifyReleaseSource(paths,before,after){
 for(const path of paths)assert.ok(permitted(path),'Unaudited release change: '+path);
 assert.deepEqual(withoutVersion(before),withoutVersion(after),'Unaudited Android configuration change');
}
export function checkReleaseSource(audited,candidate,git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:8*1024*1024})){
 for(const sha of [audited,candidate])assert.match(sha,/^[a-f0-9]{40}$/,'Expected full commit SHA');
 git('merge-base','--is-ancestor',audited,candidate);
 // Disable rename detection so both the removed and added paths are checked.
 const paths=git('diff','--no-renames','--name-only','-z',audited,candidate,'--').split('\0').filter(Boolean);
 verifyReleaseSource(paths,git('show',audited+':apps/android/app.json'),git('show',candidate+':apps/android/app.json'));
 return paths;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const paths=checkReleaseSource(process.argv[2]??'',process.argv[3]??'');
 console.log('Audited source equivalence verified; metadata differences:',paths.join(', ')||'none');
}
