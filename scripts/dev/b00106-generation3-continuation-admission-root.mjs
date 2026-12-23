// No-input root service adapter; existing scope and original reservation only.
import {generation3RootObserverConfigured} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {generation3ContinuationReviewSettings,readGeneration3ContinuationReview} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
import {buildGeneration3ContinuationAdmission} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs';
import {readGeneration3RecoveryCustody} from './b00106-generation3-recovery-custody.mjs';
import {readAuthenticatedGeneration3NativeNoEffect} from './b00106-generation3-native-noeffect-root.mjs';
const deny=()=>{throw Error('B00106_G3_CONTINUATION_ADMISSION_ROOT_DEFAULT_OFF')};
export async function readAuthenticatedGeneration3ContinuationAdmission(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||
 !generation3RootObserverConfigured(process.env)||!generation3ContinuationReviewSettings(process.env))deny();
 const review=await readGeneration3ContinuationReview(),custody=await readGeneration3RecoveryCustody();
 const native=await readAuthenticatedGeneration3NativeNoEffect();
 if(!generation3RootObserverConfigured(process.env)||!generation3ContinuationReviewSettings(process.env))deny();
 return buildGeneration3ContinuationAdmission({review,native,custody});
}
