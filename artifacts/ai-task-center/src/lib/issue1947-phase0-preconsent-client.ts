/**
 * CST DEV Phase-0 PRE-CUTOVER client, independent of B001-06 consent.
 * Provider token, signed app token, OTP challenge live in module memory only.
 * No token/OTP in URL, sessionStorage, localStorage, analytics or logs.
 */
import {
  ISSUE1947_DEV_HOST,ISSUE1947_GOOGLE_MEMORY_MS,ISSUE1947_ACTION,
  assertIssue1947Status,assertIssue1947Issued,assertIssue1947Confirmed
} from "./issue1947-phase0-preconsent-flow";
interface Stepup {
  providerToken:string;appToken:string;ownerEmail:string;
  proofUntilMs:number;challengeId?:string;expiresAtMs?:number;csrf?:string;
}
type Fetcher=typeof fetch;
let proof:Stepup|null=null;
let inFlight=false;
let clearTimer:ReturnType<typeof setTimeout>|null=null;
function discard(){
  proof=null;inFlight=false;
  if(clearTimer!==null)clearTimeout(clearTimer);
  clearTimer=null;
}
export function clearIssue1947PreconsentMemory():void{discard()}
export function bindIssue1947FreshGoogleMemory(input:{
  providerToken:string;signedAppToken:string;
  ownerEmail:string;ownerRole:string;nowMs?:number
}):boolean{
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
function current(appToken:string,now:number,minRemaining=0):Stepup{
  if(!proof||proof.appToken!==appToken||
    now>=proof.proofUntilMs-minRemaining){
    discard();throw Error("ISSUE1947_GOOGLE_PROOF_EXPIRED");
  }
  return proof;
}
const API="/api/auth/issue1947/phase0-preconsent";
async function exchange(path:string,p:Stepup,csrf?:string,
  body?:object,transport:Fetcher=fetch):Promise<unknown>{
  const headers:Record<string,string>={
    Authorization:"Bearer "+p.appToken,
    Accept:"application/json"
  };
  if(body){
    headers["Content-Type"]="application/json";
    if(csrf)headers["X-Issue1947-Phase0-Csrf"]=csrf;
  }
  const result=await transport(API+path,{
    method:body?"POST":"GET",headers,
    body:body?JSON.stringify(body):undefined,
    credentials:"omit",cache:"no-store",
    signal:AbortSignal.timeout(15000)
  });
  if(!result.ok)throw Error("ISSUE1947_API_DENIED_"+result.status);
  if(!(result.headers.get("content-type")??"").includes("application/json"))
    throw Error("ISSUE1947_RESPONSE_CONTENT_TYPE_INVALID");
  return await result.json();
}
export async function getIssue1947PreconsentStatus({
  appToken,transport=fetch
}:{appToken:string;transport?:Fetcher}):Promise<{csrf:string}>{
  if(typeof appToken!=="string"||appToken.length<48)
    throw Error("ISSUE1947_APP_SESSION_REQUIRED");
  const ephemeral={appToken} as Stepup;
  return assertIssue1947Status(await exchange("/status",ephemeral,undefined,
    undefined,transport));
}
export async function issueIssue1947Phase0Preconsent({
  appToken,transport=fetch,nowMs=Date.now()
}:{appToken:string;transport?:Fetcher;nowMs?:number}):Promise<number>{
  if(inFlight)throw Error("ISSUE1947_OTP_REQUEST_ALREADY_RUNNING");
  const p=current(appToken,nowMs,90_000);
  if(p.challengeId)throw Error("ISSUE1947_OTP_ALREADY_ISSUED");
  inFlight=true;
  try{
    const {csrf}=await getIssue1947PreconsentStatus({appToken,transport});
    p.csrf=csrf;
    const issued=assertIssue1947Issued(await exchange("/issue",p,csrf,{
      explicitAction:ISSUE1947_ACTION,
      googleAccessToken:p.providerToken
    },transport));
    p.challengeId=issued.challengeId;
    p.expiresAtMs=issued.expiresAtMs;
    return issued.expiresAtMs;
  }catch{
    // Network timeout may happen AFTER email send. Do not auto-retry.
    discard();throw Error("ISSUE1947_OTP_ISSUE_UNCONFIRMED");
  }finally{inFlight=false}
}
export async function confirmIssue1947Phase0Preconsent({
  appToken,otp,transport=fetch,nowMs=Date.now()
}:{appToken:string;otp:string;transport?:Fetcher;nowMs?:number}):Promise<{
  receiptId:string;receiptSha256:string
}>{
  if(inFlight)throw Error("ISSUE1947_OTP_CONFIRM_ALREADY_RUNNING");
  const p=current(appToken,nowMs);
  if(!p.challengeId||typeof otp!=="string"||!/^[0-9]{8}$/.test(otp))
    throw Error("ISSUE1947_OTP_INVALID");
  inFlight=true;
  const ticket=p.challengeId;
  p.challengeId=undefined; // no client-side retry even after uncertain result
  try{
    const {csrf}=await getIssue1947PreconsentStatus({appToken,transport});
    const result=assertIssue1947Confirmed(await exchange("/confirm",p,csrf,{
      explicitAction:ISSUE1947_ACTION,
      googleAccessToken:p.providerToken,challengeId:ticket,otp
    },transport));
    discard();
    return result;
  }catch{
    discard();throw Error("ISSUE1947_OTP_CONFIRM_UNCONFIRMED");
  }finally{inFlight=false}
}
