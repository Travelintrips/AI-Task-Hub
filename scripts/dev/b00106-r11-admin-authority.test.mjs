import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {r11CandidateScope,R11_SCOPE_SHA} from './b00106-r11-generation3-candidate.mjs';
import {R11_ADMIN_REQUIRED_OFF,requireR11AdminOffGates,inspectR11AdminAuthority} from './b00106-r11-admin-authority.mjs';
import {runR11AdministrativeDisposition} from './b00106-r11-admin-runner.mjs';
const s=r11CandidateScope(),ng={grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const now=Date.parse('2026-12-22T13:35:00Z');
function fixture(){
 const origin={kind:'B00106_R11_ADMIN_PROTECTED_ORIGIN_V1',environment:'CST-DEV',scopeSha256:R11_SCOPE_SHA,r11Id:s.r11Id,host:'DELL',
 observedAt:'2026-12-22T13:30:00.000Z',captureMethod:'INDEPENDENT_ELEVATED_DELL_CUSTODY_READBACK_V1',protectedReceiptSha256:'a'.repeat(64),
 fileHashes:s.nativeFiles,absentQaFiles:s.absentFiles,processCount:0,serviceCount:0,scheduledTaskCount:0,adminSystemOnlyAcl:true,parentSafe:true,sourceUnchanged:true,nonAdminReadDenied:true,...ng};
 const sourceManifest={kind:'B00106_EXPIRED_INITIAL_REVIEWED_SOURCE',reviewHead:'b'.repeat(40),reviewMerge:'c'.repeat(40),treeSha:'d'.repeat(40)};
 const approval={kind:'B00106_R11_ADMIN_OWNER_DECISION_V1',environment:'CST-DEV',scopeSha256:R11_SCOPE_SHA,r11Id:s.r11Id,decision:'RECONCILE_R11_NO_EFFECT_ONLY',ownerDecisionRef:'fixture-only-approval',
 issuedAt:'2026-12-22T13:31:00.000Z',expiresAt:'2026-12-22T13:44:00.000Z',reviewPr:555,reviewHead:sourceManifest.reviewHead,reviewMerge:sourceManifest.reviewMerge,
 custodySha256:evidenceHash(origin),sourceManifestSha256:evidenceHash(sourceManifest),...ng};
 return {origin:structuredClone(origin),approval,sourceManifest,now};
}
test('structural fixture never grants live application or recovery',()=>{const a=inspectR11AdminAuthority(fixture());assert.equal(a.liveApplyAllowed,false);assert.equal(a.structuralOnly,true);for(const k of Object.keys(ng))assert.equal(a[k],false)});
test('denies source ACL drift, original hash drift and active process',()=>{for(const patch of [{adminSystemOnlyAcl:false},{fileHashes:{}},{processCount:1},{nonAdminReadDenied:false}]){const f=fixture();Object.assign(f.origin,patch);f.approval.custodySha256=evidenceHash(f.origin);assert.throws(()=>inspectR11AdminAuthority(f),/EXACT_CUSTODY/)}});
test('denies code-review-only, prior consent, changed custody and expiration',()=>{for(const patch of [{decision:'APPROVE_CODE'},{reviewPr:549},{custodySha256:'0'.repeat(64)},{grantsExecution:true}]){const f=fixture();Object.assign(f.approval,patch);assert.throws(()=>inspectR11AdminAuthority(f),/SEPARATE_OWNER/)}assert.throws(()=>inspectR11AdminAuthority({...fixture(),now:Date.parse('2026-12-22T13:45:00Z')}),/FRESH_ADMIN/);assert.throws(()=>inspectR11AdminAuthority({...fixture(),now:NaN}),/FRESH_ADMIN/)});
test('every OFF gate required, apply separate, V3 runtime forbidden',()=>{const e={APP_ENV:'development',NODE_ENV:'development',B00106_R11_ADMIN_ENABLED:'true',...Object.fromEntries(R11_ADMIN_REQUIRED_OFF.map(k=>[k,'false']))};requireR11AdminOffGates(e);assert.throws(()=>requireR11AdminOffGates(e,true));requireR11AdminOffGates({...e,B00106_R11_ADMIN_APPLY_ENABLED:'true'},true);for(const k of R11_ADMIN_REQUIRED_OFF){assert.throws(()=>requireR11AdminOffGates({...e,[k]:'true'}));assert.throws(()=>requireR11AdminOffGates({...e,[k]:undefined}))}assert.throws(()=>requireR11AdminOffGates({...e,B00106_GENERATION3_RUNTIME_ENABLED:'true'}))});
test('runner refuses arbitrary arguments and fixture process before any connection',async()=>{await assert.rejects(runR11AdministrativeDisposition('apply',{}),/EXACT_MODE/);await assert.rejects(runR11AdministrativeDisposition('apply'),/EXACT_DEV_ADMIN_OFF_GATES/)});
