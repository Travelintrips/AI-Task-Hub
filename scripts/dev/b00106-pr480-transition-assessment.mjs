// Offline, fixed-pair structural compatibility assessment. Never imported by
// runtime, never writes a plan, ledger, or approval, and never grants authority.
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {inspectB00106ReplacementConsent} from '../../artifacts/api-server/src/lib/b00106-recovery-consent-readback.mjs';
import {buildReplacementGenerationProposal,inspectReplacementArchive,REPLACEMENT_ID}
 from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {inspectReplacementRootPlanBinding,inspectReplacementHistoricalExclusion,
 inspectReplacementAdministrativeExclusion,classifyReplacementBlockedVisibility}
 from './b00106-replacement-archive-reader.mjs';

export const PR479=Object.freeze({pr:479,head:'52390b9007385ae152372f51cb05b5a50bec763b',
 merge:'2b031bcd59d56f5b3ad59e661fd5b336c20ad78c'});
export const PR480=Object.freeze({pr:480,head:'160b77301bae4825b31a28e8eb095d80c03806d4',
 merge:'dcf0541e476e43ff2a1f39e819fff3789f68dce4'});
const deny=code=>{throw Error('B00106_PR480_TRANSITION_'+code)};
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const timestamp=x=>{
 if(typeof x!=='string'||!Number.isFinite(Date.parse(x))||new Date(x).toISOString()!==x)deny('CLOCK');
 return Date.parse(x);
};
const stableConfig=cfg=>Object.fromEntries(Object.entries(cfg).filter(([k])=>!['sourceCommit','releaseId'].includes(k)));
function reviewShape(r,pin,now){
 if(!exact(r,['headSha','ciHeadSha','author','reviewer','reviewId','state','ciConclusion','reviewedAt'])||
  r.headSha!==pin.head||r.ciHeadSha!==pin.head||r.state!=='APPROVED'||r.ciConclusion!=='success'||
  typeof r.author!=='string'||typeof r.reviewer!=='string'||!r.author||!r.reviewer||
  r.author.toLowerCase()===r.reviewer.toLowerCase()||!/^\d+$/.test(r.reviewId??'')||
  timestamp(r.reviewedAt)>now)deny('EXACT_REVIEW_REQUIRED');
}
function bindVersion(v,pin,scope,archiveFacts,now,historical){
 if(!exact(v,['plan','receipt','reviewEvidence'])||v.plan?.environment!=='CST-DEV'||
  v.plan.kind!=='B00106_SUCCESSOR_ACTIVATION_PLAN'||v.plan.version!==1||
  v.plan.candidateSha!==pin.head||v.plan.mergeSha!==pin.merge)deny('EXACT_VERSION_REQUIRED');
 const root=inspectReplacementRootPlanBinding(v.plan,scope);
 reviewShape(v.reviewEvidence,pin,now);
 const inspect=historical?inspectReplacementHistoricalExclusion:inspectReplacementAdministrativeExclusion;
 return inspect({receipt:v.receipt,rootPlan:root,archiveFacts,now});
}

/**
 * Assess the prior ledger against its ORIGINAL manifest and independently
 * reconstruct the target manifest. Inputs are projections, not authenticated
 * capabilities. A compatible result is NOT an approval, transition document,
 * or re-binding of consent. The new exclusion must be current even though the
 * old receipt may be historical. Only absence is considered; a persisted
 * replacement must go through the existing independent readback path.
 */
export function assessB00106Pr480Transition(input={}){
 if(!exact(input,['scope','archive','visibility','dbObservedAt','prior','target','issue','attempt','confirmation']))
  deny('EXACT_INPUT_REQUIRED');
 const {scope,archive,visibility,dbObservedAt,prior,target,issue,attempt,confirmation}=input;
 const now=timestamp(dbObservedAt);
 if(Math.abs(timestamp(archive?.observedAt)-now)>5000)deny('STALE_ARCHIVE');
 if(!exact(visibility,['archived_sessions','replacement_sessions','replacement_jobs','replacement_reservations'])||
  classifyReplacementBlockedVisibility(visibility)!=='ABSENT')deny('ABSENCE_REQUIRED');
 const facts=inspectReplacementArchive(scope,archive);
 const oldExclusion=bindVersion(prior,PR479,scope,facts,now,true);
 const newExclusion=bindVersion(target,PR480,scope,facts,now,false);
 if(evidenceHash(stableConfig(prior.plan.config))!==evidenceHash(stableConfig(target.plan.config))||
  prior.plan.config.releaseId===target.plan.config.releaseId||
  prior.plan.exclusionSha256===target.plan.exclusionSha256||
  prior.receipt.observationId===target.receipt.observationId||
  oldExclusion.exclusionSha256===newExclusion.exclusionSha256)
  deny('NEW_EVIDENCE_OR_CONFIG_REQUIRED');
 if(timestamp(prior.receipt.observedAt)>timestamp(issue?.issued_at)||
  timestamp(target.receipt.observedAt)<timestamp(confirmation?.confirmed_at))
  deny('TRANSITION_CHRONOLOGY');
 const historical=inspectB00106ReplacementConsent({scope,archive,dbObservedAt,
  reviewEvidence:prior.reviewEvidence,exclusionSha256:oldExclusion.exclusionSha256,issue,attempt,confirmation});
 const build=(v,e)=>buildReplacementGenerationProposal({scope,archive,review:{
  candidateSha:v.plan.candidateSha,reviewEvidenceSha256:evidenceHash(v.reviewEvidence),exclusionSha256:e.exclusionSha256}});
 const oldManifest=build(prior,oldExclusion),newManifest=build(target,newExclusion);
 const stable=m=>Object.fromEntries(Object.entries(m).filter(([k])=>!['candidateSha','reviewEvidenceSha256','exclusionSha256'].includes(k)));
 if(historical.manifestSha256!==oldManifest.manifestSha256||
  oldManifest.manifestSha256===newManifest.manifestSha256||
  evidenceHash(stable(oldManifest.manifest))!==evidenceHash(stable(newManifest.manifest)))
  deny('SCOPE_MISMATCH');
 return Object.freeze({kind:'B00106_PR480_HISTORICAL_CONSENT_COMPATIBILITY_SOURCE_ONLY',
  environment:'CST-DEV',operationId:REPLACEMENT_ID,fromPr:479,toPr:480,
  priorManifestSha256:oldManifest.manifestSha256,targetManifestSha256:newManifest.manifestSha256,
  historicalLedgerBindingVerified:true,unchangedReservationScope:true,sourceOnly:true,
  independentDbAuthenticated:false,reviewAuthenticated:false,authorityAuthenticated:false,
  grantsDeployment:false,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
  releaseDecision:'HOLD_INDEPENDENT_COMPATIBILITY_REVIEW_AND_OFFICIAL_TRANSITION_REQUIRED'});
}
