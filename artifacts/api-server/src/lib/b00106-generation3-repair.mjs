// Incident-specific consumed reservation continuation. PR #572 corrects the #571
// repair review, not a new reservation or an extension of the original consent.
import {readIndependentDevHoldReview} from './b00106-recovery-github-review.mjs';
export const G3_REPAIR=Object.freeze({kind:'CST_DEV_B00106_G3_CONSUMED_REPAIR_V1',successorId:'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',
 receiptId:'1b0c7f86-eb73-483d-8542-992b9f0f8ea8',reservationSha256:'83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879',
 journalSha256:'8d09f8293e1db4947bf1f03fa75b2e38c3c1f1839182e1ce50b2f89055beecc7',claimIntentSha256:'2da7681ef8d6cb59b498d79feb9cbd3f7f0a04c6d59ddf95bd3429b486efb2c1',
 manifestSha256:'2c56134b4cccce5110716e80a8222bc0b285bc154d0dfe7540c9ce9ed3bd352e',
 priorHead:'3610241a2bda67b0e6972fd37c9af3f4bb4cb8f9',priorMerge:'55edf3e78b1e16ebef8ad191c00c4f0b50e3f84b',priorDeployed:'c7f6fff0a65c01babd26cf52704c0ae12d4c142a',
 priorPr:569,consentPr:570,consentHead:'12a1e2a2d831e912271347c1e8f37ae162505338',deadline:'2026-12-23T12:59:24.771Z',repairPr:572,initialRepairPr:571,initialRepairHead:'10eb0b2169d7ce48216c9d73e0caed136ca2c8c5',initialRepairMerge:'210e4ff355ec29b8d22e15202b2d629db6549001'});
const prefix='B00106_GENERATION3_',keys=['REPAIR_REVIEW_PR','REPAIR_REVIEW_HEAD','REPAIR_REVIEW_MERGE'],sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const deny=x=>{throw Error('B00106_G3_REPAIR_'+x)};
export function generation3RepairSettings(e){
 if(keys.every(k=>e?.[prefix+k]===undefined))return null;
 const g=k=>e?.[prefix+k],candidateSha=g(keys[1]),expectedMergeSha=g(keys[2]);
 if(g(keys[0])!==String(G3_REPAIR.repairPr)||!sha(candidateSha)||!sha(expectedMergeSha)||candidateSha===expectedMergeSha||
 [G3_REPAIR.priorHead,G3_REPAIR.priorMerge,G3_REPAIR.consentHead,G3_REPAIR.initialRepairHead,G3_REPAIR.initialRepairMerge].some(x=>x===candidateSha||x===expectedMergeSha)||
 g('RUNTIME_REVIEW_PR')!==String(G3_REPAIR.priorPr)||g('RUNTIME_REVIEW_HEAD')!==G3_REPAIR.priorHead||g('RUNTIME_REVIEW_MERGE')!==G3_REPAIR.priorMerge||
 g('CONSENT_PR')!==String(G3_REPAIR.consentPr)||g('CONSENT_HEAD')!==G3_REPAIR.consentHead||g('CONSENT_BASE_SHA')!==G3_REPAIR.priorMerge||g('CONSENT_DEPLOYED_SHA')!==G3_REPAIR.priorDeployed||g('CONSENT_DEADLINE')!==G3_REPAIR.deadline)return false;
 return Object.freeze({prNumber:G3_REPAIR.repairPr,candidateSha,expectedMergeSha});
}
export async function readGeneration3RepairReview(e=process.env){
 const settings=generation3RepairSettings(e);if(settings===false)deny('CONFIG');if(!settings)return null;
 const review=await readIndependentDevHoldReview(settings);if(review.reviewer?.toLowerCase()!=='bizportal')deny('OWNER_REVIEW');return review;
}
export function requireGeneration3RepairReservation(plan,e=process.env){
 const settings=generation3RepairSettings(e);if(settings===false)deny('CONFIG');if(!settings)return;
 const p=plan?.payload;if(plan?.identity?.bridgeJobId!==G3_REPAIR.successorId||plan.receiptId!==G3_REPAIR.receiptId||plan.reservationSha256!==G3_REPAIR.reservationSha256||
 p?.authorizationManifestSha256!==G3_REPAIR.manifestSha256||p.candidateSha!==G3_REPAIR.priorHead||p.mergeSha!==G3_REPAIR.priorMerge||p.refreshApprovalPr!==G3_REPAIR.consentPr||p.refreshApprovalHead!==G3_REPAIR.consentHead||p.refreshDeadline!==G3_REPAIR.deadline)deny('RESERVATION');
}
