/**
 * CST DEV Phase-0 PRE-CUTOVER client. The three HTTP operations MUST be
 * generated from lib/api-spec/openapi.yaml, never hand-written fetch paths.
 * Provider token, signed app token and OTP challenge live in memory only.
 */
import {
  ISSUE1947_DEV_HOST,ISSUE1947_GOOGLE_MEMORY_MS,ISSUE1947_ACTION,
  assertIssue1947Status,assertIssue1947Issued,assertIssue1947Confirmed
} from "./issue1947-phase0-preconsent-flow";

type GeneratedOps=Pick<typeof import("@workspace/api-client-react"),
  "getIssue1947Phase0PreconsentStatus"|
  "issueIssue1947Phase0PreconsentOtp"|
  "confirmIssue1947Phase0PreconsentOtp">;
interface Stepup {
  providerToken:string;appToken:string;ownerEmail:string;
  proofUntilMs:number;challengeId?:string;expiresAtMs?:number;csrf?:string;
}
let proof:Stepup|null=null;
let inFlight=false;
let clearTimer:ReturnType<typeof setTimeout>|null=null;
function discard():void {
  proof=null;inFlight=false;
  if(clearTimer!==null)clearTimeout(clearTimer);
  clearTimer=null;
}
export function clearIssue1947PreconsentMemory():void{discard()}
export function bindIssue1947FreshGoogleMemory(input:{
  providerToken:string;signedAppToken:string;
  ownerEmail:string;ownerRole:string;nowMs?:number
}):boolean {
  discard();
  const now=input.nowMs??Date.now();
  if(typeof window!=="undefined"&&window.location.hostname!==ISSUE1947_DEV_HOST)
    return false;
  if(input.ownerRole!=="super_admin"||
     typeof input.ownerEmail!=="string"||
     !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(input.ownerEmail)||
     input.ownerEmail!==input.ownerEmail.toLowerCase().trim()||
     typeof input.providerToken!=="string"||
     input.providerToken.length<20||input.providerToken.length>8192||
     typeof input.signedAppToken!=="string"||
     input.signedAppToken.length<48||input.signedAppToken.length>4096||
     !Number.isSafeInteger(now)||now<=0)return false;
  proof={
    providerToken:input.providerToken,appToken:input.signedAppToken,
    ownerEmail:input.ownerEmail,proofUntilMs:now+ISSUE1947_GOOGLE_MEMORY_MS
  };
  clearTimer=setTimeout(discard,ISSUE1947_GOOGLE_MEMORY_MS);
  return true;
}
export function issue1947PreconsentMemoryState(nowMs=Date.now()):{
  phase:"idle"|"google_ready"|"issued";expiresAtMs:number|null
}{
  if(!proof)return {phase:"idle",expiresAtMs:null};
  if(nowMs>=proof.proofUntilMs||
    (proof.expiresAtMs!==undefined&&nowMs>=proof.expiresAtMs)){
    discard();return {phase:"idle",expiresAtMs:null};
  }
  return proof.challengeId?
    {phase:"issued",expiresAtMs:proof.expiresAtMs??null}:
    {phase:"google_ready",expiresAtMs:proof.proofUntilMs};
}
function current(appToken:string,now:number,minRemaining=0):Stepup {
  if(!proof||proof.appToken!==appToken||
    now>=proof.proofUntilMs-minRemaining){
    discard();throw Error("ISSUE1947_GOOGLE_PROOF_EXPIRED");
  }
  return proof;
}
async function operations(injected?:GeneratedOps):Promise<GeneratedOps>{
  if(injected)return injected;
  const generated=await import("@workspace/api-client-react");
  return {
    getIssue1947Phase0PreconsentStatus:generated.getIssue1947Phase0PreconsentStatus,
    issueIssue1947Phase0PreconsentOtp:generated.issueIssue1947Phase0PreconsentOtp,
    confirmIssue1947Phase0PreconsentOtp:generated.confirmIssue1947Phase0PreconsentOtp
  };
}
function options(
  appToken:string,csrf?:string
):RequestInit {
  const headers:Record<string,string>={
    Authorization:"Bearer "+appToken,
    Accept:"application/json"
  };
  if(csrf)headers["X-Issue1947-Phase0-Csrf"]=csrf;
  return {
    headers,credentials:"omit",cache:"no-store",
    signal:AbortSignal.timeout(15_000)
  };
}
export async function getIssue1947PreconsentStatus({
  appToken,transport
}:{appToken:string;transport?:GeneratedOps}):Promise<{csrf:string}>{
  if(typeof appToken!=="string"||appToken.length<48)
    throw Error("ISSUE1947_APP_SESSION_REQUIRED");
  const ops=await operations(transport);
  return assertIssue1947Status(
    await ops.getIssue1947Phase0PreconsentStatus(options(appToken))
  );
}
export async function issueIssue1947Phase0Preconsent({
  appToken,transport,nowMs=Date.now()
}:{appToken:string;transport?:GeneratedOps;nowMs?:number}):Promise<number>{
  if(inFlight)throw Error("ISSUE1947_OTP_REQUEST_ALREADY_RUNNING");
  const p=current(appToken,nowMs,90_000);
  if(p.challengeId)throw Error("ISSUE1947_OTP_ALREADY_ISSUED");
  inFlight=true;
  try{
    const ops=await operations(transport);
    const {csrf}=await getIssue1947PreconsentStatus({appToken,transport:ops});
    p.csrf=csrf;
    const issued=assertIssue1947Issued(
      await ops.issueIssue1947Phase0PreconsentOtp({
        explicitAction:ISSUE1947_ACTION,
        googleAccessToken:p.providerToken
      },options(appToken,csrf))
    );
    p.challengeId=issued.challengeId;
    p.expiresAtMs=issued.expiresAtMs;
    return issued.expiresAtMs;
  }catch{
    // SMTP may have accepted an OTP before a network timeout. No reissue.
    discard();throw Error("ISSUE1947_OTP_ISSUE_UNCONFIRMED");
  }finally{inFlight=false}
}
export async function confirmIssue1947Phase0Preconsent({
  appToken,otp,transport,nowMs=Date.now()
}:{appToken:string;otp:string;transport?:GeneratedOps;nowMs?:number}):Promise<{
  receiptId:string;receiptSha256:string
}>{
  if(inFlight)throw Error("ISSUE1947_OTP_CONFIRM_ALREADY_RUNNING");
  const p=current(appToken,nowMs);
  if(!p.challengeId||typeof otp!=="string"||!/^[0-9]{8}$/.test(otp))
    throw Error("ISSUE1947_OTP_INVALID");
  inFlight=true;
  const ticket=p.challengeId;
  p.challengeId=undefined; // one-shot: never retry uncertain consumption
  try{
    const ops=await operations(transport);
    const {csrf}=await getIssue1947PreconsentStatus({appToken,transport:ops});
    const result=assertIssue1947Confirmed(
      await ops.confirmIssue1947Phase0PreconsentOtp({
        explicitAction:ISSUE1947_ACTION,
        googleAccessToken:p.providerToken,challengeId:ticket,otp
      },options(appToken,csrf))
    );
    discard();
    return result;
  }catch{
    discard();throw Error("ISSUE1947_OTP_CONFIRM_UNCONFIRMED");
  }finally{inFlight=false}
}
