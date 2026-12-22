import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {v2InitialTransport} from './b00106-v2-producer-initial-cli.mjs';
import {reconcileBlockedReservationOnce} from '../../artifacts/api-server/src/lib/b00106-blocked-reservation-flow.mjs';
// Entirely synthetic: no network, DB, real token, or worker. Each simulated
// checkpoint is below the actual 10-second per-checkpoint timeout.
let checkpoints=0,writes=0,requests=0,committed=false,route;
const checkpoint=async()=>{checkpoints++; await sleep(9200);return {checkpoint:{replacementAbsenceVerified:!committed}}};
const transport=v2InitialTransport({token:'synthetic-test-only-'.repeat(3),fetchImpl:async(_url,opts)=>{
 requests++;
 route=reconcileBlockedReservationOnce({reserve:true,observe:checkpoint,match:async()=>({ok:true}),readConsent:async()=>({synthetic:true}),writeOnce:async()=>{writes++; await checkpoint(); await checkpoint(); await checkpoint(); committed=true;return {synthetic:true};}});
 return await Promise.race([route.then(x=>new Response(JSON.stringify(x))),new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}))]);
}});
const start=Date.now();const receipt=await transport('reserve',{});const elapsed=Date.now()-start;assert.equal(receipt.ok,true);assert.equal(requests,1);assert.equal(writes,1);assert.equal(checkpoints,5);assert.equal(committed,true);assert(elapsed>45000);console.log(JSON.stringify({kind:'SYNTHETIC_R8_BOUNDED_TRANSPORT_FIX',elapsedMs:elapsed,checkpoints,writes,requests,success:true,actualDevMutation:false}));
