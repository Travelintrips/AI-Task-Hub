import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileBlockedReservationOnce as run,withClosedClient} from './b00106-blocked-reservation-flow.mjs';

const absent={checkpoint:{replacementAbsenceVerified:true}};
const present={checkpoint:{replacementAbsenceVerified:false,replacementStatus:'BLOCKED'}};
const committed=Object.freeze({receiptId:'fixture-receipt',reservationSha256:'fixture-hash'});
const proof=Object.freeze({fixtureOnly:true});
function harness({observations=[absent,present],writeError,consentError,reserve=true,matchError}={}){
 const calls=[];
 const opts={reserve,
  observe:async()=>{calls.push('observe');const next=observations.shift();if(next instanceof Error)throw next;return next;},
  match:(observation,expected)=>{calls.push('match');assert.equal(observation,present);if(expected)assert.equal(expected,committed);if(matchError)throw matchError;return proof;},
  readConsent:async checkpoint=>{calls.push('consent');assert.equal(checkpoint,absent.checkpoint);if(consentError)throw consentError;return 'fixture-consent';},
  writeOnce:async consent=>{calls.push('write');assert.equal(consent,'fixture-consent');if(writeError)throw writeError;return committed;}
 };
 return {calls,execute:()=>run(opts)};
}
test('prior reservation needs one authenticated observation and no write',async()=>{
 const h=harness({observations:[present]});
 assert.equal(await h.execute(),proof);assert.deepEqual(h.calls,['observe','match']);
});
test('read-only absent reservation does not open consent or writer',async()=>{
 const h=harness({reserve:false,observations:[absent]});
 assert.equal(await h.execute(),null);assert.deepEqual(h.calls,['observe']);
});
test('one commit requires fresh independent matching readback',async()=>{
 const h=harness();
 assert.equal(await h.execute(),proof);assert.deepEqual(h.calls,['observe','consent','write','observe','match']);
});
test('failed first observation never becomes absence or write',async()=>{
 const e=Error('observer unavailable');const h=harness({observations:[e]});
 await assert.rejects(h.execute(),e);assert.deepEqual(h.calls,['observe']);
});
test('ambiguous observation denies before consent or write',async()=>{
 const h=harness({observations:[{checkpoint:{}}]});
 await assert.rejects(h.execute(),/REPLACEMENT_VISIBILITY_REQUIRED/);assert.deepEqual(h.calls,['observe']);
});
test('consent rejection never opens writer',async()=>{
 const e=Error('consent rejected');const h=harness({consentError:e});
 await assert.rejects(h.execute(),e);assert.deepEqual(h.calls,['observe','consent']);
});
test('uncertain commit reconciles from observation without duplicate write',async()=>{
 const h=harness({writeError:Error('uncertain commit')});
 assert.equal(await h.execute(),proof);assert.deepEqual(h.calls,['observe','consent','write','observe','match']);
});
test('uncertain commit with unavailable readback preserves original error',async()=>{
 const e=Error('uncertain commit');const h=harness({writeError:e,observations:[absent,Error('unavailable')]});
 await assert.rejects(h.execute(),e);assert.deepEqual(h.calls,['observe','consent','write','observe']);
});
test('mismatched independent result cannot report success',async()=>{
 const e=Error('receipt mismatch');const h=harness({matchError:e});
 await assert.rejects(h.execute(),e);assert.equal(h.calls.filter(c=>c==='write').length,1);
});

test('client cleanup completes before the next phase',async()=>{
 const calls=[];
 const connect=async()=>({end:async()=>{calls.push('close')}});
 assert.equal(await withClosedClient(connect,async()=>{calls.push('read');return 1}),1);
 calls.push('next');
 assert.deepEqual(calls,['read','close','next']);
});
test('failed read closes client and preserves original error',async()=>{
 const e=Error('read failed');let closes=0;
 await assert.rejects(withClosedClient(async()=>({end:async()=>{closes++}}),async()=>{throw e}),e);
 assert.equal(closes,1);
});

test('one-shot writer receives the exact observation used to validate current authorization',async()=>{
 const observation={checkpoint:{replacementAbsenceVerified:true},authority:{checkpoint:{replacementAbsenceVerified:true},reviewEvidence:{headSha:'a'.repeat(40)}}};
 const calls=[];
 const result=await run({
  reserve:true,observe:async()=>observation,
  match:(seen,expected)=>{calls.push(['match',seen,expected]);return proof;},
  readConsent:async()=>({kind:'fresh-owner-proof'}),
  writeOnce:async(consent,seen)=>{calls.push(['write',consent,seen]);return committed;}
 });
 assert.equal(result,proof);
 assert.equal(calls[0][0],'write');
 assert.equal(calls[0][1].kind,'fresh-owner-proof');
 assert.equal(calls[0][2],observation);
 assert.equal(calls[1][0],'match');
});
