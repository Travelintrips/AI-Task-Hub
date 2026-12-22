// Deterministic, source-only proposal. No authority is created by supplying
// digests or serializing the manifest. Actual fixed root observer/custody,
// independent review and one-use GitHub consent are required separately.
import {generation3Identity} from './b00106-generation3-identity.mjs';
import {CLICK_KIND,clickConsentStatement} from './b00106-generation3-click-review.mjs';
import {inspectSuccessorParentFacts} from './b00106-successor-reservation.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
const deny=()=>{throw Error('B00106_G3_RESERVATION_MANIFEST_BINDING')};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const no={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
// Pinned actual independently read R11 administrative event, not a fixture.
export const G3_R11_DISPOSITION_PIN=Object.freeze({
 priorReservationReceiptId:'7699bebd-b27e-4a11-96bd-37bc9094021f',
 priorRefreshProofSha256:'19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a',
 dispositionEventId:'00ee14a0-2cf8-46fa-bc70-41765e5e1708',
 dispositionSha256:'dee83a2f568a9c8bec86fcaa7195afb9843fb38ba1d45b12836653256d88fd83',
 legacyLedgerSha256:'87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe',
 parentHistorySha256:'f5a21f41c732fcf66403e08c1ae83b3e9796fab0305cb98600b5929c2d230cf5',
 archiveHistorySha256:'27010ab9351a38a2301749bcba503aac85ee18e46a59620265b04cdc00ce8bfb',
 archivedJobSha256:'afe56efc2971a5367f56dd5dddf9a365b5200d837bb12e045bf43dfd8113baab',
 predecessorAcceptanceSha256:'ff2f1939a1892525823dee4e92e1f44a31111a06f509bf12fa8e7602192ffab6'
});
const prior=G3_R11_DISPOSITION_PIN;
export function buildGeneration3ReservationManifest({projection:d,parentFacts:f,custody:c,config,review,now=Date.now()}={}){
 const i=generation3Identity();
 const age=Date.parse(d?.observedAt);
 if(!d||d.kind!=='B00106_GENERATION3_DISPOSITION_DB_PROJECTION_V1'||d.environment!=='CST-DEV'||d.projectRef!=='xssrfshdrtdfupgqwfdw'||d.generation!==3||
 d.parentId!==i.parentBridgeId||d.priorId!==i.archivedSuccessorId||d.nextId!==i.bridgeJobId||Object.entries(prior).some(([k,v])=>d[k]!==v)||
 d.priorStatus!=='FAILED'||d.priorEventCount!==3||d.priorSessionCount!==0||d.priorApprovalPr!==549||d.priorConsumptionCount!==1||
 ['nextLedgerRowCount','nextCollisionCount','nextReservationEventCount','nextSessionCount'].some(k=>d[k]!==0)||
 d.parentStatus!=='BLOCKED'||d.batchB006!=='PENDING'||d.batchB007!=='PENDING'||d.callbackAbsent!==true||d.resultVerifiedAbsent!==true||
 d.leaseExpiresAt!=='2026-12-22T12:16:17.265Z'||!Number.isFinite(now)||!Number.isFinite(age)||age>now||now-age>5000||
 Object.keys(no).some(k=>d[k]!==false)||!f||f.historySha256!==d.parentHistorySha256||!hex(f.parentRowSha256)||!hex(f.oldFenceSha256))deny();
 inspectSuccessorParentFacts(f,{payload:f});
 if(!c||c.kind!=='B00106_G3_RECOVERY_CUSTODY_READBACK_V1'||!hex(c.exclusionSha256)||!hex(c.currentObservationSha256)||
 Object.keys(no).some(k=>c[k]!==false)||!Number.isFinite(Date.parse(c.observedAt))||!Number.isFinite(Date.parse(c.expiresAt))||
 Date.parse(c.observedAt)>age||Date.parse(c.expiresAt)<=now||Date.parse(c.expiresAt)-Date.parse(c.observedAt)!==900000)deny();
 if(!review||!Number.isSafeInteger(review.prNumber)||review.prNumber<=555||!sha(review.candidateSha)||!sha(review.mergeSha)||review.candidateSha===review.mergeSha||!hex(review.reviewEvidenceSha256)||
 !config||Object.keys(config).sort().join('|')!=='model|node|provider|releaseId|sourceCommit'||config.sourceCommit!==review.candidateSha||config.provider!=='openai'||
 !/^[a-z0-9._:-]{1,120}$/i.test(config.releaseId??'')||!/^[a-z0-9._:-]{1,100}$/i.test(config.model??'')||/codex/i.test(config.model)||typeof config.node!=='string'||
 !/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(config.node))deny();
 const manifest=Object.freeze({...i,kind:'B00106_GENERATION3_AUTHORIZATION_MANIFEST_V3',
  candidateSha:review.candidateSha,mergeSha:review.mergeSha,reviewEvidenceSha256:review.reviewEvidenceSha256,configSha256:evidenceHash(config),
  exclusionSha256:c.exclusionSha256,parentRowSha256:f.parentRowSha256,parentFenceSha256:f.oldFenceSha256,parentHistorySha256:d.parentHistorySha256,
  archivedHistorySha256:d.archiveHistorySha256,archivedJobSha256:d.archivedJobSha256,predecessorAcceptanceSha256:d.predecessorAcceptanceSha256,
  priorDispositionEventId:d.dispositionEventId,priorDispositionSha256:d.dispositionSha256,priorR11LedgerSha256:d.legacyLedgerSha256,
  globalWorkers:false,productionChanges:false,...no});
 return Object.freeze({manifest,manifestSha256:evidenceHash(manifest),structuralOnly:true,authorityAuthenticated:false,...no});
}
export function buildGeneration3ConsentArtifact({proposal,settings,now=Date.now()}={}){
 const m=proposal?.manifest,i=generation3Identity();
 if(!m||proposal.structuralOnly!==true||proposal.authorityAuthenticated!==false||proposal.manifestSha256!==evidenceHash(m)||
 Object.keys(no).some(k=>proposal[k]!==false)||m.kind!=='B00106_GENERATION3_AUTHORIZATION_MANIFEST_V3'||
 m.candidateSha!==settings?.review?.candidateSha||m.mergeSha!==settings?.review?.expectedMergeSha||
 m.priorDispositionEventId!==prior.dispositionEventId||m.priorDispositionSha256!==prior.dispositionSha256||m.priorR11LedgerSha256!==prior.legacyLedgerSha256)deny();
 const a=settings.consent;
 return clickConsentStatement({
  kind:CLICK_KIND,purpose:'master483-job05-b00106',intent:'AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK',
  authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
  maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false,
  environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',batchId:i.batchId,jobKey:i.jobKey,parentJobId:i.parentBridgeId,archivedJobId:i.archivedSuccessorId,replacementJobId:i.bridgeJobId,
  generation:3,priorReplacementJobId:i.archivedSuccessorId,priorReservationReceiptId:prior.priorReservationReceiptId,priorRefreshProofSha256:prior.priorRefreshProofSha256,
  priorDispositionEventId:m.priorDispositionEventId,priorDispositionSha256:m.priorDispositionSha256,priorR11LedgerSha256:m.priorR11LedgerSha256,
  priorCandidateSha:'52390b9007385ae152372f51cb05b5a50bec763b',priorManifestSha256:'1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a',
  priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',priorHistoricalReceiptSha256:'d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb',
  deployedSha:a.deployedSha,consentBaseSha:a.consentBaseSha,candidateSha:m.candidateSha,mergeSha:m.mergeSha,manifestSha256:proposal.manifestSha256,exclusionSha256:m.exclusionSha256,
  reviewEvidenceSha256:m.reviewEvidenceSha256,parentHistorySha256:m.parentHistorySha256,archiveHistorySha256:m.archivedHistorySha256,predecessorAcceptanceSha256:m.predecessorAcceptanceSha256,deadline:a.deadline},now);
}
