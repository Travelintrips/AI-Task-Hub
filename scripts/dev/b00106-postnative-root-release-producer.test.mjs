import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,now,gen} from './b00106-postnative-generation-test-fixture.mjs';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {candidateRootRelease} from './b00106-postnative-root-release-producer.mjs';
const args=()=>{const f=fixture();return {claimBytes:canonicalBytes(f.claim),
readbackBytes:canonicalBytes(f.readback),planBytes:canonicalBytes(f.plan),
toolCommit:'a'.repeat(40),now,generationId:gen,
producerVerified:true,readerVerified:true,rootVerified:true}};
test('canonical candidate is nonauthorizing',()=>{
const x=candidateRootRelease(args());assert.equal(Object.keys(x.files).length,4);
assert.equal(x.validation,'B00106_POSTNATIVE_HANDOFF_PREPARED');
assert.equal(x.writesPerformed,0);assert.equal(x.grantsClaim,false)});
for(const k of ['producerVerified','readerVerified','rootVerified'])
test('missing '+k+' is denied',()=>assert.throws(()=>candidateRootRelease({...args(),[k]:false}),/AUTH_REQUIRED/));
test('forged independent DB fence rejected',()=>{const x=args(),j=JSON.parse(x.readbackBytes);
j.leaseFenceSha256='f'.repeat(64);
assert.throws(()=>candidateRootRelease({...x,readbackBytes:canonicalBytes(j)}),/FACTS/)});
test('bad claim rejected by existing strict contract',()=>{const x=args(),j=JSON.parse(x.claimBytes);
j.task.status='COMPLETE';
assert.throws(()=>candidateRootRelease({...x,claimBytes:canonicalBytes(j)}),/POSTNATIVE_GENERATION/)});
test('expired DB rejected',()=>assert.throws(()=>candidateRootRelease({...args(),now:now+32000}),/FACTS/));
test('bad generation rejected',()=>assert.throws(()=>candidateRootRelease({...args(),generationId:'invalid'}),/IDENTITY/));
