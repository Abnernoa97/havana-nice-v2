import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {verifyReleaseSource,checkReleaseSource} from '../scripts/android-release-source-gate.mjs';

const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('APK creation occurs only through an explicitly approved batch marker',()=>{
 const yaml=read('.github/workflows/v2-android-apk.yml');
 assert.match(yaml,/workflow_dispatch:/);
 assert.doesNotMatch(yaml,/working-directory:\s*v2(?:\n|$)/,
  'APK build must not use the deleted v2/ directory from the original repository');
 assert.match(yaml,/working-directory:\s*\.\n\s*run: npm ci/,
  'APK release installs at the standalone repository root');
 assert.match(yaml,/push:\n\s+branches:\s*\[main\]\n\s+paths:\n\s+- 'releases\/android-batch\.json'/);
 assert.doesNotMatch(yaml,/^\s+- 'apps\/android\/app\.json'/m);
 assert.doesNotMatch(yaml,/^\s+- '\.github\/workflows\/v2-android-apk\.yml'/m);
 assert.match(yaml,/m\.releaseMode!=='explicit-batch'/);
 assert.match(yaml,/m\.approved!==true/);
 assert.match(yaml,/m\.version!==app\.version/);
 assert.match(yaml,/m\.versionCode!==app\.android\.versionCode/);
 assert.match(yaml,/app\.android\.package!=='com\.havananice\.v2'/);
 assert.match(yaml,/m\.notes\.trim\(\)\.length<10/);
});

test('A future release marker is accepted only with explicit approval and matching version',()=>{
 const marker=new URL('../releases/android-batch.json',import.meta.url);
 if(!existsSync(marker))return; // No release requested: never build.
 const m=JSON.parse(read('releases/android-batch.json'));
 const app=JSON.parse(read('apps/android/app.json')).expo;
 assert.equal(m.approved,true);
 assert.equal(m.releaseMode,'explicit-batch');
 assert.equal(m.version,app.version);
 assert.equal(m.versionCode,app.android.versionCode);
 assert.equal(app.android.package,'com.havananice.v2');
 assert.ok(typeof m.notes==='string'&&m.notes.trim().length>=10);
});

test('Normal development CI validates Android code but does not assemble/publish APKs',()=>{
 const ci=read('.github/workflows/v2-foundation-check.yml');
 assert.match(ci,/Export Android bundle/);
 assert.match(ci,/npm run export -w @havana\/android/);
 assert.doesNotMatch(ci,/assembleRelease|git worktree add|HAVANA-NICE-V2-LATEST\.apk/);
});

test('O1 APK release permits version-only changes and rejects unaudited runtime or configuration',()=>{
 const before=JSON.stringify({expo:{version:'0.0.47',android:{versionCode:47,package:'com.havananice.v2',permissions:['POST_NOTIFICATIONS']}}});
 const after=JSON.stringify({expo:{version:'0.0.48',android:{versionCode:48,package:'com.havananice.v2',permissions:['POST_NOTIFICATIONS']}}});
 assert.doesNotThrow(()=>verifyReleaseSource(['apps/android/app.json','docs/PLAN-MAESTRO.md','releases/android-batch.json'],before,after));
 for(const path of ['apps/android/features/chat/useNativeChatController.ts','apps/pwa/public/sw.js','packages/shared/src/index.ts','cloudflare/src/index.ts','package-lock.json','.github/workflows/v2-android-apk.yml','scripts/android-release-source-gate.mjs','tests/android-batch-policy.test.mjs']){
  assert.throws(()=>verifyReleaseSource([path],before,after),/Unaudited release change/);
 }
 assert.throws(()=>verifyReleaseSource(['apps/android/app.json'],before,after.replace('POST_NOTIFICATIONS','CAMERA')),/Unaudited Android configuration change/);
 assert.throws(()=>checkReleaseSource('bad','b'.repeat(40)),/Expected full commit SHA/);
 const calls=[];const audited='a'.repeat(40),candidate='b'.repeat(40);
 const git=(...args)=>{calls.push(args);if(args[0]==='diff')return 'apps/android/app.json\0';if(args[0]==='show')return args[1].startsWith(audited)?before:after;return '';};
 assert.deepEqual(checkReleaseSource(audited,candidate,git),['apps/android/app.json']);
 assert.deepEqual(calls[0],['merge-base','--is-ancestor',audited,candidate]);
 assert.ok(calls[1].includes('--no-renames'));
 assert.throws(()=>checkReleaseSource(audited,candidate,()=>{throw Error('not ancestor');}),/not ancestor/);
});
test('O1 every executable source path triggers the foundation and APK requires exact audited ancestry',()=>{
 const foundation=read('.github/workflows/v2-foundation-check.yml'),apk=read('.github/workflows/v2-android-apk.yml');
 assert.match(foundation,/push:\n\s+branches: \[main\]\n\s+schedule:/);
 assert.doesNotMatch(foundation,/paths:|paths-ignore:/);
 assert.match(apk,/fetch-depth: 0/);
 assert.ok(apk.includes('node scripts/android-release-source-gate.mjs "$SHA" "$GITHUB_SHA"'));
 assert.match(apk,/cancel-in-progress: false/);
});

test('O1.2 recovery asset is verified before mutable aliases and never clobbered',()=>{
 const apk=read('.github/workflows/v2-android-apk.yml');
 const archive=apk.slice(apk.indexOf('name: Preserve verified versioned recovery APK'),apk.indexOf('name: Publish latest and rollback APK'));
 assert.ok(archive.includes('HAVANA-NICE-V2-RECOVERY-CODE-$CODE.apk'));
 assert.match(archive,/test "\$\(remote_digest\)" = "\$DIGEST"/);
 assert.match(archive,/cmp "\$OLD"/);
 assert.doesNotMatch(archive,/--clobber/);
 assert.ok(apk.includes('sha256sum -c SHA256SUMS.txt'));
});
