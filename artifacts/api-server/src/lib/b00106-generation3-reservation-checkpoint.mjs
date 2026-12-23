// Root-socket structural validation only. The private client admission set
// is required separately; copying this object never authorizes mutations.
import {buildGeneration3ReservationManifest,buildGeneration3ConsentArtifact} from './b00106-generation3-reservation-manifest.mjs';
import {inspectGeneration3DispositionBinding} from './b00106-generation3-disposition-binding.mjs';
import {canonicalJson} from './b00106-openai-solution.mjs';
const no={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const deny=()=>{throw Error('B00106_G3_RESERVATION_CHECKPOINT_BINDING')};
export function inspectGeneration3ReservationCheckpoint(p,settings,config,reviewEvidenceSha256,now=Date.now()){
 if(!p||Object.keys(p).sort().join('|')!==['kind','projection','parentFacts','custody','proposal','independentDbAuthenticated','databaseFenceVerified','reviewVerified',...Object.keys(no)].sort().join('|')||
 p.kind!=='B00106_G3_RESERVATION_CHECKPOINT_V1'||p.independentDbAuthenticated!==true||p.databaseFenceVerified!==true||p.reviewVerified!==true||
 p.projection?.scopePolicyVerified!==true||p.custody?.rootCustodyVerified!==true||p.custody?.structuralOnly!==false||Object.keys(no).some(k=>p[k]!==false))deny();
 const proposal=buildGeneration3ReservationManifest({projection:p.projection,parentFacts:p.parentFacts,custody:p.custody,config,
 review:{prNumber:settings.review.prNumber,candidateSha:settings.review.candidateSha,mergeSha:settings.review.expectedMergeSha,reviewEvidenceSha256},now});
 if(canonicalJson(proposal)!==canonicalJson(p.proposal))deny();
 const statement=buildGeneration3ConsentArtifact({proposal,settings,now}),m=proposal.manifest;
 const checkpoint={...p.projection,kind:'B00106_GENERATION3_DISPOSITION_READBACK_V3',globalWorkers:false,productionChanges:false,
 manifestSha256:proposal.manifestSha256,exclusionSha256:m.exclusionSha256,reviewEvidenceSha256:m.reviewEvidenceSha256,mergeSha:m.mergeSha,
 parentRowSha256:m.parentRowSha256,parentFenceSha256:m.parentFenceSha256,configSha256:m.configSha256};
 inspectGeneration3DispositionBinding(statement,checkpoint,now);
 return Object.freeze({proof:p,proposal,statement,checkpoint:Object.freeze(checkpoint),...no});
}
