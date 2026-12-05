import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateB00106WindowsCollectorEvidence as validate} from './b00106-windows-collector-token-validation.mjs';
const sid='S-1-5-21-3660050100-1077864255-3161680279-1010';
const row=(name,type,s,attrs)=>'"'+name+'","'+type+'","'+s+'","'+attrs+'"';
const users=row('BUILTIN\\Users','Alias','S-1-5-32-545','Mandatory group, Enabled by default, Enabled group');
const good={whoamiUser:'"DELL\\CST_B00106_COLLECTOR","'+sid+'"\r\n',localUser:JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid,Enabled:true,PrincipalSource:'Local'}),whoamiGroups:users};
const check=(facts=good)=>validate(facts);
test('normal Windows token groups include Everyone and mandatory integrity SIDs',()=>{
 const groups=[
  row('Everyone','Well-known group','S-1-1-0','Mandatory group, Enabled by default, Enabled group'),
  row('NT AUTHORITY\\\\Authenticated Users','Well-known group','S-1-5-11','Mandatory group, Enabled by default, Enabled group'),
  row('Mandatory Label\\\\Medium Mandatory Level','Label','S-1-16-8192','Mandatory group, Enabled by default, Enabled group'),
  row('NT AUTHORITY\\\\LOCAL','Well-known group','S-1-2-0','Mandatory group, Enabled by default, Enabled group'),
  users
 ].join('\\r\\n');
 assert.equal(check({...good,whoamiGroups:groups}).collectorSid,sid);
});
test('group list rejects malformed non-numeric SID',()=>{
 assert.throws(()=>check({...good,whoamiGroups:users+'\\r\\n'+row('bogus','Group','S-1-5-extra','Enabled group')}),/GROUP_CSV_MALFORMED/);
});

test('actual Windows token and independent local account SID must agree',()=>{const a=check();assert.equal(a.kind,'B00106_INDEPENDENT_WINDOWS_COLLECTOR_TOKEN_VERIFIED');assert.equal(a.collectorSid,sid);assert.equal(a.osTokenSidVerified,true);for(const k of ['privateKeyUsed','receiptSigned','collectorReadyToSign','grantsClaim','grantsResult','grantsAck','ownerAccepted','workerInvoked'])assert.equal(a[k],false,k);assert.equal(a.releaseDecision,'NO_GO');});
test('recreated local account with different SID is rejected',()=>{const x={...good,localUser:JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid.replace(/1010$/,'1011'),Enabled:true,PrincipalSource:'Local'})};assert.throws(()=>check(x),/COLLECTOR_SID_PIN_MISMATCH/);});
test('recreated account with token and local SID both changed is rejected',()=>{const changed=sid.replace(/1010$/,'1011');const x={...good,whoamiUser:'"DELL\\CST_B00106_COLLECTOR","'+changed+'"',localUser:JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:changed,Enabled:true,PrincipalSource:'Local'})};assert.throws(()=>check(x),/COLLECTOR_SID_PIN_MISMATCH/);});
test('disabled account is rejected',()=>{const x={...good,localUser:JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid,Enabled:false,PrincipalSource:'Local'})};assert.throws(()=>check(x),/COLLECTOR_ACCOUNT_DISABLED/);});
for(const [name,mutate] of [
 ['token is DC user',x=>{x.whoamiUser='"DELL\\user","'+sid.replace(/1010$/,'1001')+'"\r\n'}],
 ['wrong token SID',x=>{x.whoamiUser='"DELL\\CST_B00106_COLLECTOR","'+sid.replace(/1010$/,'1001')+'"\r\n'}],
 ['wrong local account',x=>{x.localUser=JSON.stringify({Name:'OWNER',SID:sid,Enabled:true,PrincipalSource:'Local'})}],
 ['domain account',x=>{x.localUser=JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid,Enabled:true,PrincipalSource:'ActiveDirectory'})}],
 ['extra fields',x=>{x.localUser=JSON.stringify({Name:'CST_B00106_COLLECTOR',SID:sid,Enabled:true,PrincipalSource:'Local',OwnerAccepted:true})}],
 ['missing account',x=>{x.localUser='null'}],
 ['malformed user CSV',x=>{x.whoamiUser='forged '+sid}],
 ['missing Users',x=>{x.whoamiGroups=row('BUILTIN\\Guests','Alias','S-1-5-32-546','Enabled group')}],
 ['Users deny-only',x=>{x.whoamiGroups=row('BUILTIN\\Users','Alias','S-1-5-32-545','Deny only')}],
 ['Users disabled',x=>{x.whoamiGroups=row('BUILTIN\\Users','Alias','S-1-5-32-545','Mandatory group, Group used for deny only')}],
 ['Administrators deny-only',x=>{x.whoamiGroups+='\r\n'+row('BUILTIN\\Administrators','Alias','S-1-5-32-544','Deny only')}],
 ['Remote Desktop Users',x=>{x.whoamiGroups+='\r\n'+row('BUILTIN\\Remote Desktop Users','Alias','S-1-5-32-555','Enabled group')}],
 ['Backup Operators',x=>{x.whoamiGroups+='\r\n'+row('BUILTIN\\Backup Operators','Alias','S-1-5-32-551','Deny only')}],
 ['CSV malformed',x=>{x.whoamiGroups+='"unterminated'}],
 ['SID prefix spoof',x=>{x.whoamiGroups=row('x','Alias','S-1-5-32-545-extra','Enabled group')}]
])test('deny '+name,()=>{const x={...good};mutate(x);assert.throws(()=>check(x),/B00106_WINDOWS_COLLECTOR_TOKEN_/);});
test('operational entrypoint cannot accept synthetic evidence from caller',()=>{const env={...process.env,NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_B00106_WINDOWS_COLLECTOR_ENABLED:'true'};const moduleUrl=new URL('./b00106-postnative-windows-collector-token.mjs',import.meta.url).href;const source="import {inspectB00106WindowsCollectorToken as f} from "+JSON.stringify(moduleUrl)+";f({syntheticEvidence:{},syntheticPlatform:'win32',syntheticEnv:{}});";const r=spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8',env,timeout:10000});assert.notEqual(r.status,0);assert.match(r.stderr,/B00106_WINDOWS_COLLECTOR_TOKEN_/);});
test('default-off CLI never signs or creates ACK',()=>{const env={...process.env,NODE_ENV:'development',APP_ENV:'development'};delete env.AI_TASK_DEV_B00106_WINDOWS_COLLECTOR_ENABLED;const r=spawnSync(process.execPath,[fileURLToPath(new URL('./b00106-postnative-windows-collector-token.mjs',import.meta.url)),'read-only'],{encoding:'utf8',env,timeout:10000});assert.equal(r.status,2);const out=JSON.parse(r.stderr.trim());assert.equal(out.privateKeyUsed,false);assert.equal(out.receiptSigned,false);assert.equal(out.grantsAck,false);assert.equal(out.releaseDecision,'NO_GO');});
