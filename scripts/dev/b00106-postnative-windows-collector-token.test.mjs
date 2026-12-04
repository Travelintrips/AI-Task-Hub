import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inspectB00106WindowsCollectorToken as inspect}
 from './b00106-postnative-windows-collector-token.mjs';

process.env.NODE_ENV='test';process.env.APP_ENV='development';
const sid='S-1-5-21-3660050100-1077864255-3161680279-1010';
const grp=s=>'"BUILTIN\\Users","Alias","'+s+'","Mandatory group, Enabled by default, Enabled group"';
const good={
 whoamiUser:'"DELL\\CST_B00106_COLLECTOR","'+sid+'"\r\n',
 localUser:JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid,
  Enabled:true,PrincipalSource:'Local'}),
 whoamiGroups:grp('S-1-5-32-545')
};
const settings={NODE_ENV:'development',APP_ENV:'development',
 AI_TASK_DEV_B00106_WINDOWS_COLLECTOR_ENABLED:'true'};
const check=(facts=good,env=settings)=>inspect({
 syntheticEvidence:facts,syntheticPlatform:'win32',syntheticEnv:env
});

test('actual Windows token and independent local account SID must agree',()=>{
 const a=check();
 assert.equal(a.kind,'B00106_INDEPENDENT_WINDOWS_COLLECTOR_TOKEN_VERIFIED');
 assert.equal(a.collectorSid,sid);
 assert.equal(a.osTokenSidVerified,true);
 assert.equal(a.standardUserGroupVerified,true);
 for(const key of ['privateKeyUsed','receiptSigned','collectorReadyToSign',
  'grantsClaim','grantsResult','grantsAck','ownerAccepted','workerInvoked'])
  assert.equal(a[key],false,key);
 assert.equal(a.releaseDecision,'NO_GO');
 assert.equal(a.privateKey,undefined);
});
test('recreated account name with a different SID is rejected',()=>{
 const x={...good,localUser:JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid.replace(/1010$/,'1011'),Enabled:true,PrincipalSource:'Local'})};
 assert.throws(()=>check(x),/COLLECTOR_SID_PIN_MISMATCH/);
});
test('disabled staged account cannot be used to sign',()=>{
 const x={...good,localUser:JSON.stringify({
  Name:'CST_B00106_COLLECTOR',SID:sid,Enabled:false,PrincipalSource:'Local'})};
 assert.throws(()=>check(x),/COLLECTOR_ACCOUNT_DISABLED/);
});
for(const [name,mutate] of [
 ['token is DC user',x=>{x.whoamiUser='"DELL\\user","'+sid.replace(/1010$/,'1001')+'"'}],
 ['wrong Windows SID',x=>{x.whoamiUser='"DELL\\CST_B00106_COLLECTOR","'+sid.replace(/1010$/,'1001')+'"'}],
 ['wrong account name',x=>{x.localUser=JSON.stringify({Name:'OWNER',SID:sid,Enabled:true,PrincipalSource:'Local'})}],
 ['domain account',x=>{x.localUser=JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid,Enabled:true,PrincipalSource:'ActiveDirectory'})}],
 ['extra untrusted fields',x=>{x.localUser=JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid,Enabled:true,PrincipalSource:'Local',OwnerAccepted:true})}],
 ['missing account',x=>{x.localUser='null'}],
 ['unstructured whoami',x=>{x.whoamiUser='CST_B00106_COLLECTOR '+sid}],
 ['missing users group',x=>{x.whoamiGroups=grp('S-1-5-32-558')}],
 ['Administrators',x=>{x.whoamiGroups+='\n'+grp('S-1-5-32-544')}],
 ['Remote Desktop Users',x=>{x.whoamiGroups+='\n'+grp('S-1-5-32-555')}],
 ['Backup Operators',x=>{x.whoamiGroups+='\n'+grp('S-1-5-32-551')}],
 ['Remote Management Users',x=>{x.whoamiGroups+='\n'+grp('S-1-5-32-580')}],
 ['Power Users',x=>{x.whoamiGroups+='\n'+grp('S-1-5-32-547')}],
 ['Account Operators',x=>{x.whoamiGroups+='\n'+grp('S-1-5-32-548')}],
 ['Hyper-V Administrators',x=>{x.whoamiGroups+='\n'+grp('S-1-5-32-578')}]
]){
 test('deny '+name,()=>{const x={...good};mutate(x);
  assert.throws(()=>check(x),/B00106_WINDOWS_COLLECTOR_TOKEN_/);
 });
}
test('default OFF, wrong environment and platform cannot claim identity',()=>{
 for(const env of [
  {...settings,AI_TASK_DEV_B00106_WINDOWS_COLLECTOR_ENABLED:'false'},
  {...settings,NODE_ENV:'production'},
  {...settings,APP_ENV:'production'}
 ])assert.throws(()=>check(good,env),/DEFAULT_OFF_OR_WRONG_PLATFORM/);
 assert.throws(()=>inspect({syntheticEvidence:good,syntheticPlatform:'linux',
  syntheticEnv:settings}),/DEFAULT_OFF_OR_WRONG_PLATFORM/);
});
test('real default-off CLI never signs or creates an ACK',()=>{
 const env={...process.env,NODE_ENV:'development',APP_ENV:'development'};
 delete env.AI_TASK_DEV_B00106_WINDOWS_COLLECTOR_ENABLED;
 const r=spawnSync(process.execPath,
  [fileURLToPath(new URL('./b00106-postnative-windows-collector-token.mjs',import.meta.url)),'read-only'],
  {encoding:'utf8',env,timeout:10000});
 assert.equal(r.status,2);
 const out=JSON.parse(r.stderr.trim());
 assert.equal(out.kind,'B00106_WINDOWS_COLLECTOR_TOKEN_NO_GO');
 assert.equal(out.privateKeyUsed,false);
 assert.equal(out.receiptSigned,false);
 assert.equal(out.grantsAck,false);
 assert.equal(out.releaseDecision,'NO_GO');
});

test('non-test callers cannot supply forged token, group or account facts',()=>{
 const env={...process.env,NODE_ENV:'development',APP_ENV:'development',
  AI_TASK_DEV_B00106_WINDOWS_COLLECTOR_ENABLED:'true'};
 const moduleUrl=new URL('./b00106-postnative-windows-collector-token.mjs',import.meta.url).href;
 const source="import {inspectB00106WindowsCollectorToken as f} from "+
  JSON.stringify(moduleUrl)+";f({syntheticPlatform:'win32',"+
  "syntheticEvidence:{whoamiUser:'forged',localUser:'{}',whoamiGroups:'forged'}});";
 const r=spawnSync(process.execPath,['--input-type=module','-e',source],
  {encoding:'utf8',env,timeout:10000});
 assert.notEqual(r.status,0);
 assert.match(r.stderr,/SYNTHETIC_OS_TOKEN_OVERRIDE_FORBIDDEN/);
});
