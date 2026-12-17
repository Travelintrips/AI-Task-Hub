// CST-DEV Issue1947: non-secret UI intent for distinct Phase-0 consent.
export const ISSUE1947_DEV_HOST="dev-ai-task.cstlogistic.co.id";
export const ISSUE1947_PRECONSENT_PAGE="/issue1947/phase0-preconsent";
export const ISSUE1947_PRECONSENT_STEPUP_KEY="cst_dev_issue1947_phase0_preconsent_google_v1";
export const ISSUE1947_ACTION="APPROVE_DEV_PHASE0_RUNTIME_CUTOVER_ONLY";
export const ISSUE1947_PURPOSE="CST_DEV_ISSUE1947_PHASE0_RUNTIME_CUTOVER_V1";
export const ISSUE1947_TARGET_SOURCE_SHA="d1c294bc29984f4fdfb99ea45240514e5bd785e6";
export const ISSUE1947_GOOGLE_MEMORY_MS=5*60_000;
const INTENT_TTL=10*60_000;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
export interface Phase0IntentStorage {
  getItem(name:string):string|null;
  setItem(name:string,value:string):void;
  removeItem(name:string):void;
}
export function stageIssue1947GoogleStepup(input:{
  host:string;storage:Phase0IntentStorage;nowMs?:number
}):void {
  const now=input.nowMs??Date.now();
  if(input.host!==ISSUE1947_DEV_HOST||!Number.isSafeInteger(now)||now<=0)
    throw Error("ISSUE1947_DEV_GOOGLE_STEPUP_DENIED");
  // No token, OTP, email, Owner ID, receipt or consent in browser storage.
  input.storage.setItem(ISSUE1947_PRECONSENT_STEPUP_KEY,String(now));
}
export function consumeIssue1947GoogleStepup(input:{
  host:string;storage:Phase0IntentStorage;nowMs?:number
}):boolean {
  const saved=input.storage.getItem(ISSUE1947_PRECONSENT_STEPUP_KEY);
  input.storage.removeItem(ISSUE1947_PRECONSENT_STEPUP_KEY);
  const now=input.nowMs??Date.now();
  if(input.host!==ISSUE1947_DEV_HOST||
     typeof saved!=="string"||!/^[0-9]{13}$/.test(saved)||
     !Number.isSafeInteger(now)||now<=0)return false;
  const at=Number(saved);
  return now>=at&&now-at<=INTENT_TTL;
}
function noGrant(x:Record<string,unknown>):boolean{
  return x.releaseAuthorized===false&&x.prodAuthorized===false&&
    x.devRuntimeActivated===false;
}
export function assertIssue1947Status(value:unknown):{csrf:string}{
  const x=value as Record<string,unknown>|null;
  if(!x||Array.isArray(x)||
     x.kind!=="CST_DEV_PHASE0_PRECONSENT_STATUS_V1"||
     x.purpose!==ISSUE1947_PURPOSE||x.action!==ISSUE1947_ACTION||
     x.targetSourceSha!==ISSUE1947_TARGET_SOURCE_SHA||
     x.requiresFreshGoogleStepUp!==true||!noGrant(x)||
     typeof x.csrf!=="string"||!SHA.test(x.csrf))
    throw Error("ISSUE1947_PRECONSENT_NOT_READY");
  return {csrf:x.csrf};
}
export function assertIssue1947Issued(value:unknown,nowMs=Date.now()):{
  challengeId:string;expiresAtMs:number
}{
  const x=value as Record<string,unknown>|null;
  const expiry=typeof x?.expiresAt==="string"?Date.parse(x.expiresAt):NaN;
  if(!x||Array.isArray(x)||x.code!=="CUTOVER_OTP_SENT"||
     x.cutoverIntentRecorded!==false||!noGrant(x)||
     typeof x.challengeId!=="string"||!UUID.test(x.challengeId)||
     !Number.isSafeInteger(nowMs)||!Number.isFinite(expiry)||
     expiry<=nowMs||expiry-nowMs>5*60_000)
    throw Error("ISSUE1947_OTP_ISSUE_NOT_VERIFIED");
  return {challengeId:x.challengeId,expiresAtMs:expiry};
}
export function assertIssue1947Confirmed(value:unknown):{
  receiptId:string;receiptSha256:string
}{
  const x=value as Record<string,unknown>|null;
  if(!x||Array.isArray(x)||x.code!=="CUTOVER_INTENT_RECORDED"||
     x.cutoverIntentRecorded!==true||!noGrant(x)||
     typeof x.receiptId!=="string"||!UUID.test(x.receiptId)||
     typeof x.receiptSha256!=="string"||!SHA.test(x.receiptSha256))
    throw Error("ISSUE1947_RECEIPT_NOT_VERIFIED");
  return {receiptId:x.receiptId,receiptSha256:x.receiptSha256};
}
