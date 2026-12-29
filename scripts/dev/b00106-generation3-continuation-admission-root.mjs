// No-input root service adapter; existing scope and original reservation only.
import {generation3RootObserverConfigured} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {generation3ContinuationReviewSettings,readGeneration3ContinuationReview} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
import {buildGeneration3ContinuationAdmission} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs';
import {readGeneration3RecoveryCustody} from './b00106-generation3-recovery-custody.mjs';
import {readAuthenticatedGeneration3NativeNoEffect,readAuthenticatedGeneration3NativeSnapshot} from './b00106-generation3-native-noeffect-root.mjs';
const deny=()=>{throw Error('B00106_G3_CONTINUATION_ADMISSION_ROOT_DEFAULT_OFF')};
export async function readAuthenticatedGeneration3ContinuationAdmission(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||
 !generation3RootObserverConfigured(process.env)||!generation3ContinuationReviewSettings(process.env))deny();
 return readAdmission(false);
}
export async function readAuthenticatedGeneration3ContinuationPair(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||
 !generation3RootObserverConfigured(process.env)||!generation3ContinuationReviewSettings(process.env))deny();
 return readAdmission(true);
}
async function readAdmission(paired){
 const review=await readGeneration3ContinuationReview(),custody=await readGeneration3RecoveryCustody();
 const {native,snapshot}=paired?await readAuthenticatedGeneration3NativeSnapshot():{native:await readAuthenticatedGeneration3NativeNoEffect()};
 if(!generation3RootObserverConfigured(process.env)||!generation3ContinuationReviewSettings(process.env))deny();
 const admission=buildGeneration3ContinuationAdmission({review,native,custody});
 if(!paired)return admission;
 const {priorClaim,reservation,candidateSha,mergeSha,reviewEvidenceSha256,...state}=snapshot;
 if(priorClaim.observedAt!==state.observedAt)deny();
 const checkpoint={kind:'B00106_GENERATION3_OPERATIONAL_CHECKPOINT_V1',environment:'CST-DEV',generation:3,
  state,reservation,candidateSha,mergeSha,reviewEvidenceSha256,custody,
  grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
 return {checkpoint,admission};
}
