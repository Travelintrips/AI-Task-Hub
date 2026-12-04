import type {B006Configuration} from './b00106-openai-solution.mjs';

/** DEV-only alternate signed failure path, default OFF. */
export function enabledB00106PostnativeSolverBridge(
  env?:Record<string,string|undefined>
):boolean;

/** Validates the sealed, genuine post-native receipt; never fabricates workerRun. */
export function readB00106PostnativeFailureContext(args:{
  evidence:string[];
  scope:{batchId:string;jobKey:string;bridgeJobId:string;operationId:string;callbackId:string};
  config:B006Configuration;
}):any;

/** Confirms exact fourth claim, independently approved custodian/Owner,
 * global unique nonce and one official WORKER_FAILED in the DB event chain. */
export function verifyB00106PostnativeFailureHistory(rows:any[],proof:any):{
  mode:'GENUINE_POSTNATIVE_FAILURE';
  failureProofHash:string;
  nativeRunId:string;
  originalNativeRunId:string;
  nonceReceiptId:string;
  failureReceiptId:string;
  grantsClaim:false;
  grantsResult:false;
  grantsAck:false;
  releaseDecision:'NO_GO';
};
