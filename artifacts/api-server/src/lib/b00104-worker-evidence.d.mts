export interface B00104Scope {batchId:string;jobKey:string;bridgeJobId:string;callbackId:string;}
export const B00104_BATCH_ID:string;
export const B00104_JOB_KEY:string;
export const B00104_NORMAL_WORKER:string;
export const B00104_RECOVERY_WORKER:string;
export const B00104_EVIDENCE_DIRECTORY:string;
export function isB00104(batchId:unknown,jobKey:unknown):boolean;
export function canonicalJson(value:unknown):string;
export function evidenceHash(value:unknown):string;
export function projectNativeWorkerRun(value:unknown):any;
export function parseControlledCheckpoint(value:unknown,expected:B00104Scope):{workerRun:any;report:any};
export function checkpointInputHash(workerRun:unknown,scope:B00104Scope):string;
export function makeCheckpointProof(input:{workerRun:unknown;scope:B00104Scope;normalClaim:{receiptId:string;owner:string;receivedAt:string};previousCheckpoint:unknown;recordedAt:string}):any;
export function readCheckpointProof(evidence:unknown,scope:B00104Scope):any;
export function parseFunctionalWorkerRun(value:unknown,proof:any,scope:B00104Scope):{workerRun:any;result:any};
export function buildFunctionalSummary(input:{workerRun:any;result:any;proof:any;nativeReceiptFile:{path:string;sha256:string}}):string;
export function validateFunctionalSummary(text:string,proof:any):any;
