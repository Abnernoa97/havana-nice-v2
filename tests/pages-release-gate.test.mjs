import test from 'node:test';
import assert from 'node:assert/strict';
import {auditState,waitForPagesAudit} from '../scripts/pages-release-gate.mjs';
const sha='a'.repeat(40);
const run=(patch={})=>({workflow_id:410133103,head_sha:sha,head_branch:'main',name:'HAVANA NICE V2 foundation check',id:1,run_attempt:1,status:'completed',conclusion:'success',...patch});
test('Pages never accepts another commit, workflow, branch or older successful run',()=>{
 assert.equal(auditState([run()],sha),'approved');
 assert.equal(auditState([run({head_sha:'b'.repeat(40)})],sha),'pending');
 assert.equal(auditState([run({workflow_id:1})],sha),'pending');
 assert.equal(auditState([run({head_branch:'other'})],sha),'pending');
 assert.equal(auditState([run(),run({id:2,conclusion:'failure'})],sha),'rejected');
 assert.equal(auditState([run(),run({id:2,status:'in_progress'})],sha),'pending');
});
test('Pages waits for approval, refuses failed or superseded source and times out closed',async()=>{
 let clock=0,polls=0;
 const reply=data=>({ok:true,json:async()=>data});
 const delay=async ms=>{clock+=ms};
 const request=async url=>url.includes('/git/ref/')?reply({object:{sha}}):reply({workflow_runs:++polls<2?[]:[run()]});
 await waitForPagesAudit(sha,{request,now:()=>clock,delay,timeout:60_000});
 assert.equal(polls,2);
 await assert.rejects(waitForPagesAudit(sha,{request:async()=>reply({workflow_runs:[run({conclusion:'failure'})]}),now:()=>0,delay}),/did not pass/);
 await assert.rejects(waitForPagesAudit(sha,{request:async url=>url.includes('/git/ref/')?reply({object:{sha:'b'.repeat(40)}}):reply({workflow_runs:[run()]}),now:()=>0,delay}),/superseded/);
 clock=0;
 await assert.rejects(waitForPagesAudit(sha,{request:async()=>reply({workflow_runs:[]}),now:()=>clock,delay,timeout:30_000}),/Timed out/);
});
