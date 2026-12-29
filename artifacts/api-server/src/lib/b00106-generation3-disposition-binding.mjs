// Structural V3 binding, explicitly not authority. The independent readback
// and root custody must be authenticated by a future reviewed runtime port.
import {clickConsentStatement,CLICK_KIND} from './b00106-generation3-click-review.mjs';
const deny=()=>{throw Error('B00106_GENERATION3_DISPOSITION_BINDING')};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function inspectGeneration3DispositionBinding(statement,checkpoint,now=Date.now()){
 const s=clickConsentStatement(statement,now),c=checkpoint;
 if(!c||c.kind!=='B00106_GENERATION3_DISPOSITION_READBACK_V3'||c.environment!=='CST-DEV'||c.projectRef!==s.projectRef||
 c.generation!==3||c.parentId!==s.parentJobId||c.priorId!==s.archivedJobId||c.nextId!==s.replacementJobId||
 c.priorReservationReceiptId!==s.priorReservationReceiptId||c.priorRefreshProofSha256!==s.priorRefreshProofSha256||
 c.dispositionEventId!==s.priorDispositionEventId||c.dispositionSha256!==s.priorDispositionSha256||
 c.legacyLedgerSha256!==s.priorR11LedgerSha256||c.priorApprovalPr!==549||c.priorConsumptionCount!==1||
 c.priorStatus!=='FAILED'||c.priorEventCount!==3||c.priorSessionCount!==0||c.nextCollisionCount!==0||
 c.nextReservationEventCount!==0||c.nextLedgerRowCount!==0||c.callbackAbsent!==true||c.resultVerifiedAbsent!==true||
 c.parentStatus!=='BLOCKED'||c.batchB006!=='PENDING'||c.batchB007!=='PENDING'||
 c.parentHistorySha256!==s.parentHistorySha256||c.archiveHistorySha256!==s.archiveHistorySha256||
 c.predecessorAcceptanceSha256!==s.predecessorAcceptanceSha256||c.exclusionSha256!==s.exclusionSha256||
 c.mergeSha!==s.mergeSha||c.manifestSha256!==s.manifestSha256||c.reviewEvidenceSha256!==s.reviewEvidenceSha256||
 ![c.dispositionSha256,c.legacyLedgerSha256,c.parentHistorySha256,c.archiveHistorySha256,c.exclusionSha256].every(sha)||
 c.leaseExpiresAt!=='2026-12-22T12:16:17.265Z'||!Number.isFinite(Date.parse(c.observedAt))||
 Date.parse(c.observedAt)<=Date.parse(c.leaseExpiresAt)||Date.parse(c.observedAt)>now||now-Date.parse(c.observedAt)>5000||
 c.globalWorkers!==false||c.productionChanges!==false||
 ['grantsClaim','grantsExecution','grantsResult','grantsAck'].some(k=>c[k]!==false))deny();
 return Object.freeze({kind:CLICK_KIND,generation:3,priorDispositionEventId:c.dispositionEventId,
 priorDispositionSha256:c.dispositionSha256,priorR11LedgerSha256:c.legacyLedgerSha256,
 structuralBindingOnly:true,authenticatedReadback:false,grantsReservation:false,grantsClaim:false,
 grantsExecution:false,grantsResult:false,grantsAck:false});
}
