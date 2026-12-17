import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {prepareExitUnknownPatch,describePatch,ANCHOR,REPLACEMENT} from './b00106-openclaw-exec-unknown-exit-patch.mjs';
const fixture='/*'.padEnd(512,'x')+'*/function buildExecExitOutcome(e){'+ANCHOR+'return t;}';
test('patch modifies only the pinned missing-exit default and preserves exit65',()=>{
 const r=prepareExitUnknownPatch(fixture,{requirePinnedHash:false});
 assert.equal(r.patched.includes(ANCHOR),false);
 assert.equal(r.patched.includes(REPLACEMENT),true);
 assert.equal(r.patched.replace(REPLACEMENT,ANCHOR),fixture);
 assert.notEqual(r.sourceSha256,r.patchedSha256);
});
test('patched outcome fails closed for null or missing code',()=>{
 const text=prepareExitUnknownPatch(fixture,{requirePinnedHash:false}).patched;
 const fnSource=text.slice(text.indexOf('function buildExecExitOutcome(e)'));
 const build=new Function('return ('+fnSource+')')();
 for(const code of [null,undefined]){
  const result=build({exit:{exitCode:code,reason:'exit',exitSignal:null},aggregated:'synthetic',durationMs:1});
  assert.equal(result.status,'failed');assert.equal(result.exitCode,null);
  assert.equal(result.failureKind,'exit-unknown');
 }
 assert.equal(build({exit:{exitCode:0,reason:'exit'}}),0);
 assert.equal(build({exit:{exitCode:65,reason:'exit'}}),65);
});
test('real-world baseline hash is required before any change',()=>{
 assert.throws(()=>prepareExitUnknownPatch(fixture),/BASELINE_CHANGED/);
 assert.throws(()=>prepareExitUnknownPatch(fixture.replace(ANCHOR,'const t=5;'),{requirePinnedHash:false}),/ANCHOR_NOT_UNIQUE/);
});
test('missing or duplicate patch anchor denied',()=>{
 assert.throws(()=>prepareExitUnknownPatch('x'.repeat(1000),{requirePinnedHash:false}),/ANCHOR_NOT_UNIQUE/);
 assert.throws(()=>prepareExitUnknownPatch(fixture+ANCHOR,{requirePinnedHash:false}),/ANCHOR_NOT_UNIQUE/);
});
test('candidate never issues any worker/claim/ACK authority',()=>{
 const r=describePatch(fixture,{requirePinnedHash:false});
 assert.equal(r.unknownExitFailsClosed,true);
 assert.equal(r.grantsClaim,false);assert.equal(r.grantsAck,false);
 assert.equal(r.releaseDecision,'NO_GO');
});
test('default execution on non-Windows never changes the OS',()=>{
 if(process.platform==='win32')return;
 const path=fileURLToPath(new URL('./b00106-openclaw-exec-unknown-exit-patch.mjs',import.meta.url));
 const r=spawnSync(process.execPath,[path],{encoding:'utf8',timeout:10000});
 assert.equal(r.status,2);
 assert.match(r.stderr,/B00106_OC_EXIT_PATCH_WINDOWS_DEV_REQUIRED/);
});
