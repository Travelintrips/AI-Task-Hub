// CST-DEV read-only proof contract: grants no claim, execution, or ACK.
import {createHash} from 'node:crypto';
import {verifyNoEffect,sameLeaseMillisecond} from './b00106-expired-noeffect-guard.mjs';
const fail=c=>{throw Error('B00106_RECLAIM_'+c)};
const sha=v=>createHash('sha256').update(v).digest('hex');
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const fresh=(s,now)=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&now-Date.parse(s)<=120000&&Date.parse(s)<=now+5000;
export function inspectReclaimCandidate({observation,original,root,owner},now=Date.now()){
 const finding=verifyNoEffect(observation,now);
 const b=observation.db.bridge,e=observation.db.events,claim=e[1];
 if(e.length!==2||claim.kind!=='JOB_CLAIMED'||!uuid(claim.id)||!/^claimed:[0-9a-f-]{36}$/i.test(claim.eventId??'')||!uuid(claim.eventId.slice(8)))fail('CLAIM_HISTORY');
 if(!original||original.bridgeId!==b.id||original.sourceCommit!=='3f4fd7d8bdfd9254e987b462eb93dc56da718299'||original.worker!=='gpt02-dev'||
    original.claimReceiptId!==claim.id||original.token!==claim.eventId.slice(8)||!sameLeaseMillisecond(original.leaseUntil,b.leaseUntil))fail('ORIGINAL_FENCE');
 if(!root||root.kind!=='B00106_ROOT_NO_EFFECT_REVIEW'||root.originalClaimReceiptId!==claim.id||
    root.fenceHash!==sha(original.token)||root.instructionSha256!==observation.dell.files[0].sha256||
    !/^[0-9a-f]{64}$/.test(root.journalSha256??'')||!/^[0-9a-f]{64}$/.test(root.dbEvidenceSha256??'')||
    !fresh(root.reviewedAt,now))fail('ROOT_REVIEW');
 if(!owner||owner.kind!=='B00106_OWNER_NO_EFFECT_APPROVAL'||owner.batchId!=='cca69bba-0582-474b-aec8-1c478afbf09e'||
    owner.bridgeId!==b.id||owner.claimReceiptId!==claim.id||
    owner.rootReviewHash!==sha(JSON.stringify(root))||!fresh(owner.approvedAt,now)||
    !uuid(owner.nonce)||owner.nonce===original.token)fail('OWNER_APPROVAL');
 const binding={bridgeId:b.id,originalReceipt:claim.id,originalFenceHash:sha(original.token),
   sourceCommit:original.sourceCommit,rootReviewHash:sha(JSON.stringify(root)),
   ownerApprovalHash:sha(JSON.stringify(owner)),observation:finding.disposition};
 return {kind:'B00106_SOURCE_ONLY_RECOVERY_CANDIDATE',binding,candidateHash:sha(JSON.stringify(binding)),
   authenticatedPrincipalsRequired:true,serverCASRequired:true,
   grantsClaim:false,grantsExecution:false,grantsAck:false};
}
