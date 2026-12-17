// Deterministic data for disposable B001-06 postnative generation fixtures.
import {createHash} from 'node:crypto';
import {canonicalBytes,POSTNATIVE_FROZEN_FILES,POSTNATIVE_FROZEN_NODE} from './b00106-postnative-generation-contract.mjs';
import {POSTNATIVE_IMMUTABLE,POSTNATIVE_RUN,POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const now=Date.parse('2026-12-03T17:12:00Z');
export const gen='00000000-0000-4000-8000-000000000444';
export const token='00000000-0000-4000-8000-000000000555';
export const ids=['00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000802',
 '00000000-0000-4000-8000-000000000803','00000000-0000-4000-8000-000000000804'];
export const iso=n=>new Date(n).toISOString();
export function fixture(){
 const claim={accepted:true,postNative:true,scope:'CST-DEV-B00106-POSTNATIVE-BLOCKED',
  task:{id:B006_RECLAIM_BRIDGE,owner:'gpt02-dev',status:'RUNNING',
   lease_token:token,lease_until:iso(now+900000)},
  thirdClaimReceiptId:ids[0],custodianReceiptId:ids[1],ownerReceiptId:ids[2],
  priorNativeRunId:POSTNATIVE_RUN};
 const readback={kind:'B00106_POSTNATIVE_INDEPENDENT_DB_READBACK',
  bridgeId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,
  batchId:B006_RECLAIM_BATCH,jobKey:'B001-06',status:'RUNNING',owner:'gpt02-dev',
  source:'OPENCLAW',leaseFenceSha256:sha(token),leaseUntil:claim.task.lease_until,
  claimEventId:'claimed:'+token,claimReceiptId:ids[3],
  thirdClaimReceiptId:ids[0],custodianReceiptId:ids[1],ownerReceiptId:ids[2],
  historicalEventCount:11,priorNativeRunId:POSTNATIVE_RUN,
  callbackRecorded:false,resultRecorded:false,ackRecorded:false,
  observedAt:iso(now-1000)};
 const plan={config:{sourceCommit:POSTNATIVE_SOURCE,releaseId:'b00106-dev-20261203-pr286',
  provider:'openai',model:'gpt-6-astra',node:POSTNATIVE_FROZEN_NODE},
  manifest:{kind:'B00106_SOURCE_MANIFEST',sourceCommit:POSTNATIVE_SOURCE,
   files:POSTNATIVE_FROZEN_FILES.map(x=>({...x}))}};
 const claimBytes=canonicalBytes(claim),readbackBytes=canonicalBytes(readback),planBytes=canonicalBytes(plan);
 const release={kind:'B00106_POSTNATIVE_ROOT_RELEASE',
  scope:'CST-DEV-B001-06-POSTNATIVE',bridgeId:B006_RECLAIM_BRIDGE,
  generationId:gen,generationIndex:4,frozenSourceCommit:POSTNATIVE_SOURCE,
  reviewedToolCommit:'a'.repeat(40),originalNativeRunId:POSTNATIVE_RUN,
  previousJournalSha256:POSTNATIVE_IMMUTABLE.postnativeJournalSha256,
  protectedReadbackSha256:POSTNATIVE_IMMUTABLE.protectedReadbackSha256,
  newLeaseFenceSha256:sha(token),claimSha256:sha(claimBytes),
  dbReadbackSha256:sha(readbackBytes),planSha256:sha(planBytes),
  custodianReceiptId:ids[1],ownerReceiptId:ids[2],claimReceiptId:ids[3],
  issuedAt:iso(now-1000),expiresAt:iso(now+90000)};
 return {claim,readback,plan,release};
}
