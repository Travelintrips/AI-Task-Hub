import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {inspectRefreshApprovalReaderSettings,refreshRuntimePortSurface} from './b00106-refresh-runtime-ports.mjs';
const ca='-----BEGIN CERTIFICATE-----\nsynthetic-only\n-----END CERTIFICATE-----';
const config=()=>({NODE_ENV:'development',APP_ENV:'development',
 B00106_OWNER_OTP_ISSUE_ENABLED:'false',B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'false',B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false',
 B00106_APPROVAL_READER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',B00106_APPROVAL_READER_DB_PORT:'5432',
 B00106_APPROVAL_READER_DB_USER:'ai_task_b00106_owner_approval_reader_dev',B00106_APPROVAL_READER_DB_PASSWORD:'synthetic-only-reader',
 B00106_DB_CA_PEM:ca,B00106_DB_CA_SHA256:createHash('sha256').update(ca).digest('hex')});
test('refresh composes trusted read-only role without any OTP, mail or consent writer configuration',()=>{
 const v=inspectRefreshApprovalReaderSettings(config());assert.ok(v);assert.equal(v.user,'ai_task_b00106_owner_approval_reader_dev');
 assert.equal(v.port,5432);assert.equal(v.tlsServerName,v.host);assert.equal(Object.isFrozen(v),true);
});
test('refresh refuses prod, other role, endpoint, CA drift, or any enabled legacy port',()=>{
 for(const change of [{APP_ENV:'production'},{NODE_ENV:'production'},{B00106_APPROVAL_READER_DB_HOST:'db.other.supabase.co'},
 {B00106_APPROVAL_READER_DB_PORT:'6543'},{B00106_APPROVAL_READER_DB_USER:'postgres'},
 {B00106_DB_CA_SHA256:'f'.repeat(64)},{B00106_APPROVAL_READER_DB_PASSWORD:''},
 {B00106_OWNER_OTP_ISSUE_ENABLED:'true'},{B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'true'},{B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'}])
  assert.equal(inspectRefreshApprovalReaderSettings({...config(),...change}),null);
});
test('refresh surface cannot expose OTP issuance, mail, attempts or consent writer',async()=>{
 const calls=[],candidateSha='a'.repeat(40),read=()=>{},review=()=>{},snapshot=()=>{};
 const p=refreshRuntimePortSurface({candidateSha,withReader:read,readCurrentReview:review,readCurrentSnapshot:snapshot,
 reconcileReplacement:async v=>{calls.push(v);return null}});
 assert.deepEqual(Object.keys(p).sort(),['candidateSha','withReader','readCurrentReview','readCurrentSnapshot','reserveConfirmedSuccessor','readConfirmedSuccessorReservation'].sort());
 await p.readConfirmedSuccessorReservation();await p.reserveConfirmedSuccessor({reviewEvidence:'fixture'});
 assert.deepEqual(calls,[{reserve:false},{reserve:true,reviewEvidence:'fixture'}]);assert.equal(Object.isFrozen(p),true);
});
test('actual runtime selects dedicated composition behind exact live gate before legacy OTP requirements',()=>{
 const src=readFileSync(new URL('./b00106-recovery-runtime-ports.mjs',import.meta.url),'utf8');
 assert.match(src,/const refreshOnly=replacement&&isB00106ReplacementRefreshLiveEnabled\(e\);/);
 assert.match(src,/const base=refreshOnly\?createRefreshApprovalReaderPort\(e\):createB00106OwnerRuntimePorts\(\);/);
 assert.match(src,/if\(!base.withApprovalReader\|\|\(!refreshOnly&&/);
 assert.match(src,/if\(refreshOnly\)return refreshRuntimePortSurface/);
});
