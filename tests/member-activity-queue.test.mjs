import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const source=readFileSync(new URL('../packages/shared/src/member-activity.ts',import.meta.url),'utf8')
 .replace("import {HAVANA_V2_DEV_API_BASE_URL as API} from './api-base';","const API='https://activity.invalid';");
const compiled=Buffer.from(stripTypeScriptTypes(source)).toString('base64');
test('encrypted disk boundary retains pending activity across restart; acknowledges by ID and isolates revoked sessions',async()=>{
 const diskRows=new Map(),disk={async read(token){return structuredClone(diskRows.get(token)||[]);},
 async write(token,events){diskRows.set(token,structuredClone(events));}};
 const original=globalThis.fetch;
 let first,second,third,calls=[],status=200;
 try{
  globalThis.fetch=async(_url,options)=>{
   const body=JSON.parse(options.body);calls.push({body,token:options.headers.Authorization});
   if(status===0)throw new TypeError('offline');
   if(status!==200)return new Response('{}',{status});
   return Response.json({accepted:body.events.map(x=>x.id),rejected:[]});
  };
  first=await import('data:text/javascript;base64,'+compiled+'#first');
  first.configureMemberActivityStorage(disk);first.setMemberActivityForeground(false);first.setMemberActivitySession('alpha','android');
  assert.equal(await first.logMemberActivity('alpha','module.open','calendar','android'),true);
  assert.equal(await first.logMemberActivity('alpha','module.open','calendar','android'),true);
  assert.equal(await first.logMemberActivity('beta','module.open','chat','android'),false);
  assert.equal(diskRows.get('alpha').length,1);assert.equal(calls.length,0);
  const saved=diskRows.get('alpha')[0];
  second=await import('data:text/javascript;base64,'+compiled+'#restart');
  second.configureMemberActivityStorage(disk);second.setMemberActivityForeground(false);second.setMemberActivitySession('alpha','android');
  status=0;second.setMemberActivityForeground(true);await second.flushMemberActivity();second.setMemberActivityForeground(false);
  assert.equal(calls.length,1);assert.equal(diskRows.get('alpha')[0].id,saved.id);
  status=200;second.setMemberActivityForeground(true);await second.flushMemberActivity();second.setMemberActivityForeground(false);
  assert.equal(calls[1].body.events[0].id,saved.id);assert.equal(calls[1].body.events[0].at,saved.at);
  assert.equal(diskRows.get('alpha').length,0);
  third=await import('data:text/javascript;base64,'+compiled+'#revoked');
  third.configureMemberActivityStorage(disk);third.setMemberActivityForeground(false);third.setMemberActivitySession('beta','iphone');
  assert.equal(await third.logMemberActivity('alpha','module.open','home','iphone'),false);
  await third.logMemberActivity('beta','module.open','home','iphone');
  status=401;third.setMemberActivityForeground(true);await third.flushMemberActivity();
  assert.equal(diskRows.get('beta').length,0);
  assert.equal(await third.logMemberActivity('beta','module.open','audio','iphone'),false);
  third.setMemberActivityForeground(false);third.setMemberActivitySession('','iphone');
  assert.equal(await third.logMemberActivity('beta','module.open','home','iphone'),false);
 }finally{
  for(const instance of [first,second,third])instance?.setMemberActivityForeground(false);
  globalThis.fetch=original;
 }
});

test('playback observer counts advancing media only and excludes seeks, pause and unknown background gaps',async()=>{
 const mod=await import('data:text/javascript;base64,'+compiled+'#audio');
 const tracker=mod.createAudioActivityTracker(),events=[];
 const emit=(token,track,observation)=>events.push({token,track,...observation});
 for(let n=0;n<=30;n++)tracker.sample('alpha','track',true,n,n*1000,emit);
 assert.equal(events.length,1);assert.equal(events[0].seconds,30);assert.equal(events[0].startedAt,0);
 tracker.sample('alpha','track',true,1000,31000,emit);
 tracker.sample('alpha','track',true,1001,32000,emit);
 tracker.sample('alpha','track',true,1200,50000,emit);
 tracker.sample('alpha','track',false,1200,51000,emit);
 assert.equal(events[1].seconds,31);assert.equal(events[1].playbackId,events[0].playbackId);
 tracker.sample('beta','track',true,1,52000,emit);
 tracker.sample('beta','track',false,1,53000,emit);
 assert.equal(events.length,2);
});
