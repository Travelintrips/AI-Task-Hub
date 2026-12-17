export const RETRY_VERIFY_KIND:string;
export const RETRY_OWNER_KIND:string;
export function enabledRetry1(env:Record<string,string|undefined>):boolean;
export function baseRetry1(row:any,events:any[],at:number,options?:{allowUnexpired?:boolean}):{
  first:any;current:any;originalCustodian:any;originalOwner:any;currentFenceSha256:string;
};
export function retry1CustodianIntent(row:any,events:any[],body:any,at:number):{
  first:any;current:any;originalCustodian:any;originalOwner:any;
  currentFenceSha256:string;evidenceSha256:string;successorJournalSha256:string;
};
export function retry1OwnerIntent(row:any,events:any[],body:any,at:number):{
  first:any;current:any;custodian:any;originalCustodian:any;originalOwner:any;currentFenceSha256:string;
};
export function retry1ClaimIntent(row:any,events:any[],body:any,at:number):{
  first:any;current:any;custodian:any;owner:any;originalCustodian:any;
  originalOwner:any;currentFenceSha256:string;oldLeaseToken:string;
};
export type Retry1Readiness = {
  enabled:boolean;readiness:string;bridgeJobId:string;
  originalClaimReceiptId?:string;currentClaimReceiptId?:string;
  custodianReceiptId?:string;evidenceSha256?:string;
};
export function retry1Readiness(row:any,events:any[],at:number):Retry1Readiness;
