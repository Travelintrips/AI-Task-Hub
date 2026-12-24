// Existing protected receiver directory + authenticated read-only observer.
// Nothing in this reader creates a disposition, changes a lease or grants use.
import {join} from 'node:path';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {generation3RootObserverConfigured,generation3NativeConfig} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {readGeneration3ForwardSourceGit} from './b00106-generation3-forward-source-readonly.mjs';
import {readAuthenticatedGeneration3PriorClaim,readAuthenticatedGeneration3ContinuationState} from './b00106-generation3-consumed-state-reader.mjs';
import {readSuccessorRootProtectedFile,SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
import {inspectExactG3NativeNoEffectFromPriorClaim} from './b00106-generation3-noeffect.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
const deny=x=>{throw Error('B00106_G3_NATIVE_NOEFFECT_ROOT_'+x)};
export async function readAuthenticatedGeneration3NativeNoEffect(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||!generation3RootObserverConfigured(process.env))deny('DEFAULT_OFF');
 return (await readNative(false)).native;
}
export async function readAuthenticatedGeneration3NativeSnapshot(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||!generation3RootObserverConfigured(process.env))deny('DEFAULT_OFF');
 return readNative(true);
}
async function readNative(paired){
 const config=generation3NativeConfig(process.env),identity=generation3Identity();
 if(!config||config.sourceCommit!==G3_REPAIR.priorHead)deny('CONFIG');
 const path=join(SUCCESSOR_ACTIVATION_ROOT,'receiver',G3_REPAIR.successorId,'native-noeffect.json');
 const bytes=await readSuccessorRootProtectedFile(path,4194304);
 let bundle,instruction;
 try{bundle=JSON.parse(bytes.toString('utf8'));instruction=JSON.parse(Buffer.from(bundle.files['initial-instruction.json'],'base64').toString('utf8'))}catch{deny('BUNDLE')}
 if(bytes.toString('utf8')!==canonicalJson(bundle)+'\n')deny('BUNDLE');
 const forwardSource=readGeneration3ForwardSourceGit(instruction.sourcePlan?.manifest);
 const snapshot=paired?await readAuthenticatedGeneration3ContinuationState():null;
 const priorClaim=paired?snapshot.priorClaim:await readAuthenticatedGeneration3PriorClaim();
 if(priorClaim.independentDbAuthenticated!==true)deny('PRIOR_CLAIM');
 const reservation={parentBridgeId:identity.parentBridgeId,successorId:identity.bridgeJobId,reservationSha256:G3_REPAIR.reservationSha256};
 const classification=inspectExactG3NativeNoEffectFromPriorClaim({bundle,config,reservation,instruction,priorClaim});
 if(!(await readSuccessorRootProtectedFile(path,4194304)).equals(bytes)||!generation3RootObserverConfigured(process.env)||
 Date.now()-Date.parse(priorClaim.observedAt)>15000)deny('BUNDLE_CHANGED_OR_STALE');
 // Root-protected copy proves byte preservation, not direct Windows ACL or
 // independent producer identity; this is not an authorization/receipt.
 const native=Object.freeze({kind:'B00106_G3_NATIVE_NOEFFECT_ROOT_READBACK_V1',priorClaim,classification,forwardSource,
  bundleSha256:evidenceHash(bytes),rootProtectedBundleVerified:true,independentDbAuthenticated:true,
  rootCustodyVerified:false,independentOriginAuthenticated:false,
  grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
 return {native,snapshot};
}
