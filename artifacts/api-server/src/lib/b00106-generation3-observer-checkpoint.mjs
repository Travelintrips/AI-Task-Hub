// The G3 disposition snapshot is a read-only checkpoint, not an admission
// to write or execute. Root custody and new Owner consent remain separate.
const deny=()=>{throw Error('B00106_GENERATION3_OBSERVER_PROJECTION')};
const keys=['kind','environment','projectRef','generation','parentId','priorId','nextId','priorStatus','priorEventCount','priorSessionCount',
 'priorReservationReceiptId','priorRefreshProofSha256','priorApprovalPr','dispositionEventId','dispositionSha256','legacyLedgerSha256',
 'priorConsumptionCount','nextLedgerRowCount','nextCollisionCount','nextReservationEventCount','nextSessionCount','callbackAbsent','resultVerifiedAbsent',
 'parentStatus','batchB006','batchB007','parentHistorySha256','archiveHistorySha256','archivedJobSha256','predecessorAcceptanceSha256',
 'leaseExpiresAt','observedAt','scopePolicyVerified','independentDbAuthenticated','grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck',
 'databaseFenceVerified','candidateSha','mergeSha','reviewEvidenceSha256','reviewVerified'];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
export function inspectGeneration3ObserverCheckpoint(p,settings,reviewSha256,now=Date.now()){
 if(!p||Object.keys(p).sort().join('|')!==keys.slice().sort().join('|')||
 p.kind!=='B00106_GENERATION3_DISPOSITION_DB_PROJECTION_V1'||p.environment!=='CST-DEV'||p.projectRef!=='xssrfshdrtdfupgqwfdw'||p.generation!==3||
 p.parentId!=='978fd789-c82f-487a-8a6c-ba5039f0bf5c'||p.priorId!=='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'||p.nextId!=='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'||
 p.priorReservationReceiptId!=='7699bebd-b27e-4a11-96bd-37bc9094021f'||p.priorRefreshProofSha256!=='19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a'||
 p.legacyLedgerSha256!=='87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe'||
 p.parentHistorySha256!=='f5a21f41c732fcf66403e08c1ae83b3e9796fab0305cb98600b5929c2d230cf5'||
 p.predecessorAcceptanceSha256!=='ff2f1939a1892525823dee4e92e1f44a31111a06f509bf12fa8e7602192ffab6'||
 p.priorStatus!=='FAILED'||p.priorEventCount!==3||p.priorSessionCount!==0||p.priorApprovalPr!==549||p.priorConsumptionCount!==1||
 p.nextLedgerRowCount!==0||p.nextCollisionCount!==0||p.nextReservationEventCount!==0||p.nextSessionCount!==0||
 p.parentStatus!=='BLOCKED'||p.batchB006!=='PENDING'||p.batchB007!=='PENDING'||!uuid(p.dispositionEventId)||p.dispositionEventId===p.priorReservationReceiptId||
 ['dispositionSha256','archiveHistorySha256','archivedJobSha256','reviewEvidenceSha256'].some(k=>!hex(p[k]))||
 ['callbackAbsent','resultVerifiedAbsent','scopePolicyVerified','independentDbAuthenticated','databaseFenceVerified','reviewVerified'].some(k=>p[k]!==true)||
 ['grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'].some(k=>p[k]!==false)||
 !sha(p.candidateSha)||!sha(p.mergeSha)||settings?.prNumber!==555||p.candidateSha!==settings.candidateSha||p.mergeSha!==settings.expectedMergeSha||
 p.reviewEvidenceSha256!==reviewSha256||p.leaseExpiresAt!=='2026-12-22T12:16:17.265Z'||!Number.isFinite(now)||
 !Number.isFinite(Date.parse(p.observedAt))||new Date(p.observedAt).toISOString()!==p.observedAt||
 Date.parse(p.observedAt)<=Date.parse(p.leaseExpiresAt)||Date.parse(p.observedAt)>now||now-Date.parse(p.observedAt)>5000)deny();
 return Object.freeze({...p});
}
