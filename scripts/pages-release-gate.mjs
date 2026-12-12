import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const api='https://api.github.com/repos/Abnernoa97/havana-nice-v2';
const workflow=410133103;
export function auditState(runs,sha){
 const matches=runs.filter(r=>r.workflow_id===workflow&&r.head_sha===sha&&r.head_branch==='main'&&r.name==='HAVANA NICE V2 foundation check');
 const run=matches.sort((a,b)=>b.id-a.id||b.run_attempt-a.run_attempt)[0];
 if(!run||run.status!=='completed')return 'pending';
 return run.conclusion==='success'?'approved':'rejected';
}
export async function waitForPagesAudit(sha,{request=fetch,now=Date.now,delay=sleep,timeout=480_000}={}){
 assert.match(sha,/^[a-f0-9]{40}$/,'Missing exact Pages commit');
 const deadline=now()+timeout;
 const get=async path=>{
  const response=await request(api+path,{headers:{Accept:'application/vnd.github+json','User-Agent':'HAVANA-NICE-V2-Pages-gate'},signal:AbortSignal.timeout(10_000)});
  if(!response.ok)throw Error('GitHub audit API '+response.status);
  return response.json();
 };
 while(now()<deadline){
  let payload;
  try{payload=await get('/actions/workflows/'+workflow+'/runs?branch=main&head_sha='+sha+'&per_page=10');}
  catch(error){console.warn('Audit status unavailable:',String(error));await delay(20_000);continue;}
  assert.ok(Array.isArray(payload.workflow_runs),'Invalid audit response');
  const state=auditState(payload.workflow_runs,sha);
  if(state==='rejected')throw Error('Exact Pages commit did not pass the foundation audit');
  if(state==='approved'){
   const branch=await get('/git/ref/heads/main');
   assert.equal(branch.object?.sha,sha,'Pages candidate superseded by a newer main commit');
   return;
  }
  await delay(20_000);
 }
 throw Error('Timed out awaiting exact Pages audit; production remains unchanged');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const sha=process.env.CF_PAGES_COMMIT_SHA??'';
 assert.equal(process.env.CF_PAGES_BRANCH,'main','Only main may publish V2 Pages');
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),sha,'Pages checkout does not match deployment SHA');
 await waitForPagesAudit(sha);
 console.log('Pages foundation audit verified:',sha);
}
